// Regression checks over CDP: public zip downloads, dangerous .exe is blocked.
// Prereqs: app on CDP port 9222, HTTPS-Only irrelevant (https URLs).
// Usage: node cdp-regression-test.mjs [port] [downloadsDir]
import { readFileSync, rmSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = process.argv[2] ?? '9222';
const downloadsDir = process.argv[3] ?? join(process.env.USERPROFILE ?? '', 'Downloads');
const zipPath = join(downloadsDir, 'Hello-World-master.zip');
const exePath = join(downloadsDir, '7zr.exe');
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
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails));
  return res.result?.result?.value;
};
const evalNavigate = (url) =>
  evalJs(
    readFileSync(join(evalsDir, 'navigate.js'), 'utf8').replace(
      'URL_TO_NAVIGATE',
      JSON.stringify(url),
    ),
  );

let failures = 0;
const record = (name, passed, detail) => {
  if (!passed) failures++;
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name} (${detail})`);
};

try {
  // Case 1: public zip downloads with the Content-Disposition name.
  rmSync(zipPath, { force: true });
  await evalNavigate('https://codeload.github.com/octocat/Hello-World/zip/refs/heads/master');
  let zipSize = -1;
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    try {
      const size = statSync(zipPath).size;
      if (size > 0) {
        zipSize = size;
        break;
      }
    } catch {}
  }
  record('public zip downloaded', zipSize === 351, `${zipSize} bytes`);

  // Case 2: dangerous .exe navigation is blocked and writes no file.
  rmSync(exePath, { force: true });
  await evalNavigate('https://www.7-zip.org/a/7zr.exe');
  await sleep(15000);
  const exeWritten = existsSync(exePath);
  record('dangerous exe blocked', !exeWritten, `exists=${exeWritten}`);
} finally {
  ws.close();
}
console.log(failures === 0 ? 'REGRESSION CASES PASSED' : `${failures} CASE(S) FAILED`);
process.exitCode = failures === 0 ? 0 : 1;
