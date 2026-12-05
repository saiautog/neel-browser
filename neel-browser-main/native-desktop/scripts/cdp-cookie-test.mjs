// Native download cookie-jar end-to-end test over CDP:
//   1. /set       -> WebView2 stores neelcookie=e2e_ok for 127.0.0.1
//   2. /echo-download -> attachment; the Rust manager must forward the cookie
// Prereqs: app on CDP port 9222, scripts/test-loopback-server.js running,
// HTTPS-Only disabled for the loopback http URLs.
// Usage: node cdp-cookie-test.mjs [port] [downloadsDir]
import { readFileSync, rmSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = process.argv[2] ?? '9222';
const downloadsDir = process.argv[3] ?? join(process.env.USERPROFILE ?? '', 'Downloads');
const echoPath = join(downloadsDir, 'cookie-echo.txt');
const evalsDir = join(dirname(fileURLToPath(import.meta.url)), 'cdp-evals');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
const main =
  targets.find((t) => t.type === 'page' && /tauri\.localhost/i.test(t.url)) ??
  targets.find((t) => t.type === 'page');
if (!main) throw new Error('main webview not found');

const ws = new WebSocket(main.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});
let seq = 0;
const pending = new Map();
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
};
const send = (method, params = {}) => {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
};
const evalJs = async (expression) => {
  const res = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (res.result?.exceptionDetails) {
    throw new Error(`page eval failed: ${JSON.stringify(res.result.exceptionDetails)}`);
  }
  return res.result?.result?.value;
};
const evalNavigate = (url) =>
  evalJs(
    readFileSync(join(evalsDir, 'navigate.js'), 'utf8').replace(
      'URL_TO_NAVIGATE',
      JSON.stringify(url),
    ),
  );

try {
  rmSync(echoPath, { force: true });

  // Make sure the loopback host is allowed over http (HTTPS-Only off).
  await evalNavigate('neel://settings');
  await sleep(1500);
  const toggle = await evalJs(
    readFileSync(join(evalsDir, 'toggle-https-only.js'), 'utf8')
      .split('WANTED_STATE')
      .join('false'),
  );
  console.log(`httpsOnly: ${JSON.stringify(toggle)}`);
  await sleep(800);

  // Set the cookie in the WebView2 jar.
  await evalNavigate('http://127.0.0.1:8100/set');
  await sleep(2000);

  // Download the echo attachment; the Rust manager should forward the cookie.
  await evalNavigate('http://127.0.0.1:8100/echo-download');

  let content = null;
  for (let i = 0; i < 50; i++) {
    await sleep(500);
    try {
      content = readFileSync(echoPath, 'utf8');
      if (content.includes('neelcookie=e2e_ok')) break;
    } catch {
      // file not written yet
    }
  }
  console.log(`echo file content: ${JSON.stringify(content ?? '(missing)')}`);
  const ok = !!content && content.includes('neelcookie=e2e_ok');
  console.log(ok ? 'OK: native download forwarded the WebView cookie jar' : 'FAIL: cookie missing');
  process.exitCode = ok ? 0 : 1;
} finally {
  ws.close();
}
