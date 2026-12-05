// CDP driver for the native Neel Browser app (WebView2).
// Usage:
//   node cdp-driver.mjs list
//   node cdp-driver.mjs eval "<js>"   [--port 9222]
//   node cdp-driver.mjs shot out.png  [--port 9222]
const port = (() => {
  const i = process.argv.indexOf('--port');
  return i > 0 ? Number(process.argv[i + 1]) : 9222;
})();
const [cmd, ...rest] = process.argv.slice(2);

const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());

if (cmd === 'list') {
  for (const t of targets) {
    console.log(JSON.stringify({ type: t.type, title: t.title, url: t.url, id: t.id }));
  }
  process.exit(0);
}

// The main UI webview: Tauri 2 serves it from http://tauri.localhost on Windows.
const main =
  targets.find((t) => t.type === 'page' && /tauri\.localhost/i.test(t.url)) ??
  targets.find((t) => t.type === 'page');
if (!main) {
  console.error('no page target');
  process.exit(1);
}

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
function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
}

if (cmd === 'eval' || cmd === 'evalfile') {
  const expression =
    cmd === 'eval' ? rest.join(' ') : (await import('node:fs')).readFileSync(rest[0], 'utf8');
  const res = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (res.result?.exceptionDetails) {
    console.error(JSON.stringify(res.result.exceptionDetails, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify(res.result?.result?.value ?? null));
} else if (cmd === 'shot') {
  await send('Page.enable');
  const res = await send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(rest[0], Buffer.from(res.result.data, 'base64'));
  console.log('saved');
} else {
  console.error('unknown command');
  process.exit(1);
}
ws.close();
process.exit(0);
