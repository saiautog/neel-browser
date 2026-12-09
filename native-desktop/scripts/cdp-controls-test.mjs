// End-to-end native download controls test, driven over CDP in one process:
//   navigate -> pause -> verify transfer stopped -> resume -> verify progress
//   -> cancel -> verify cancelled + partial file removed.
// Prereqs: app launched with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=
//   --remote-debugging-port=9222 and scripts/test-loopback-server.js running.
// Usage: node cdp-controls-test.mjs [port] [downloadsDir]
import { readFileSync, statSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = process.argv[2] ?? '9222';
const downloadsDir = process.argv[3] ?? join(process.env.USERPROFILE ?? '', 'Downloads');
const targetPath = join(downloadsDir, 'slow.bin');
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
function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
}
async function evalJs(expression) {
  const res = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (res.result?.exceptionDetails) {
    throw new Error(`page eval failed: ${JSON.stringify(res.result.exceptionDetails)}`);
  }
  return res.result?.result?.value;
}
const evalNavigate = (url) =>
  evalJs(readFileSync(join(evalsDir, 'navigate.js'), 'utf8').replace('URL_TO_NAVIGATE', JSON.stringify(url)));
const click = (label) =>
  evalJs(
    readFileSync(join(evalsDir, 'click-button.js'), 'utf8').replace(
      'BUTTON_LABEL',
      JSON.stringify(label),
    ),
  );
const dialogText = async () => {
  const st = await evalJs(
    `(() => { const d = document.querySelector('[role="dialog"]'); return { open: !!d, text: d ? d.innerText.slice(0, 220) : '' }; })()`,
  );
  return st ?? { open: false, text: '' };
};
const fileSize = () => {
  try {
    return statSync(targetPath).size;
  } catch {
    return -1;
  }
};
const fileExists = () => {
  try {
    statSync(targetPath);
    return true;
  } catch {
    return false;
  }
};

const results = [];
const record = (name, passed, detail) => {
  results.push({ name, passed, detail });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name} (${detail})`);
};

try {
  rmSync(targetPath, { force: true });

  // Fresh history so the dialog shows only this download.
  await evalJs(
    `localStorage.setItem('neel.downloads.v1', '[]'); location.reload(); 'reloading'`,
  );
  await sleep(3000);

  // Navigate to the throttled file.
  await evalNavigate('http://127.0.0.1:8100/slow.bin');
  await sleep(1000);
  if (!(await dialogText()).open) {
    await click('Open Downloads');
    await sleep(600);
  }

  // Open the downloads popover and wait for Pause to appear, then click it.
  let paused = false;
  for (let i = 0; i < 50; i++) {
    await sleep(500);
    const res = await click('Pause');
    if (res && res.clicked === 'Pause') {
      paused = true;
      break;
    }
  }
  record('download started (Pause clicked)', paused, paused ? 'engine streaming' : 'no Pause button');
  if (!paused) throw new Error('download never started');

  // Pause took effect: Resume appears and the file stops growing.
  let sawResume = false;
  for (let i = 0; i < 12; i++) {
    await sleep(500);
    if ((await dialogText()).text.includes('Resume')) {
      sawResume = true;
      break;
    }
  }
  record('pause shows Resume', sawResume, sawResume ? 'item paused' : 'still active');

  const atPause = fileSize();
  await sleep(4000);
  const afterPause = fileSize();
  record(
    'transfer stopped while paused',
    atPause > 0 && atPause === afterPause,
    `${atPause} -> ${afterPause} bytes`,
  );

  // Resume: file grows again.
  const clickResume = await click('Resume');
  record('resume clicked', !!(clickResume && clickResume.clicked === 'Resume'), JSON.stringify(clickResume));
  let sizeAfterResume = -1;
  let grew = false;
  for (let i = 0; i < 20; i++) {
    await sleep(1000);
    sizeAfterResume = fileSize();
    if (sizeAfterResume > afterPause) {
      grew = true;
      break;
    }
  }
  record('transfer resumes', grew, `${afterPause} -> ${sizeAfterResume} bytes`);

  // Cancel: item cancelled and the partial file is removed.
  const clickCancel = await click('Cancel');
  record('cancel clicked', !!(clickCancel && clickCancel.clicked === 'Cancel'), JSON.stringify(clickCancel));
  await sleep(2500);
  const st = await dialogText();
  const gone = !fileExists();
  record(
    'cancelled + partial file removed',
    gone && st.text.includes('Cancelled'),
    `fileGone=${gone} dialog="${st.text.replace(/\n/g, ' | ')}"`,
  );

  const failed = results.filter((r) => !r.passed).length;
  console.log(failed === 0 ? 'ALL CONTROL CASES PASSED' : `${failed} CASE(S) FAILED`);
  process.exitCode = failed === 0 ? 0 : 1;
} finally {
  ws.close();
}
