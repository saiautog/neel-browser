// Verify toolbar/menu internal pages open in a NEW tab (current one preserved),
// and that Open file / Show in folder use distinct icons.
// Usage: node cdp-toolbar-test.mjs [port]
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = process.argv[2] ?? '9222';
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

// Give the active tab a real page so "preserved" is observable.
await evalJs(
  readFileSync(join(evalsDir, 'navigate.js'), 'utf8').replace(
    'URL_TO_NAVIGATE',
    '"https://example.com"',
  ),
);
await sleep(5000);

const tabsSnapshot = () =>
  evalJs(`(() => {
    const tabs = [...document.querySelectorAll('[role="tab"]')].map(t => (t.getAttribute('aria-label') || t.textContent || '').trim());
    return { tabs, count: tabs.length };
  })()`);

let failures = 0;
const record = (name, passed, detail) => {
  if (!passed) failures++;
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name} (${detail})`);
};

const before = await tabsSnapshot();
const click = (label) =>
  evalJs(
    readFileSync(join(evalsDir, 'click-button.js'), 'utf8').replace(
      'BUTTON_LABEL',
      JSON.stringify(label),
    ),
  );

// Bookmarks toolbar button -> new tab.
await click('Open Bookmarks');
await sleep(2500);
const afterBookmarks = await tabsSnapshot();
record(
  'bookmarks opens new tab',
  afterBookmarks.count === before.count + 1 &&
    afterBookmarks.tabs.some((t) => t.includes('Bookmarks')),
  JSON.stringify(afterBookmarks.tabs),
);

// Menu -> History -> new tab.
await click('Browser menu');
await sleep(600);
await click('History');
await sleep(2500);
const afterHistory = await tabsSnapshot();
record(
  'menu history opens new tab',
  afterHistory.count === afterBookmarks.count + 1 &&
    afterHistory.tabs.some((t) => t.includes('History')),
  JSON.stringify(afterHistory.tabs),
);

// Menu -> Downloads page -> new tab.
console.log('menu open:', JSON.stringify(await click('Browser menu')));
await sleep(800);
console.log('downloads click:', JSON.stringify(await click('Downloads')));
await sleep(2500);
const afterDownloads = await tabsSnapshot();
record(
  'menu downloads opens new tab',
  afterDownloads.count === afterHistory.count + 1 &&
    afterDownloads.tabs.some((t) => t.includes('Downloads')),
  JSON.stringify(afterDownloads.tabs),
);

// Menu -> Settings -> new tab.
console.log('menu open:', JSON.stringify(await click('Browser menu')));
await sleep(800);
console.log('settings click:', JSON.stringify(await click('Settings')));
await sleep(2500);
const afterSettings = await tabsSnapshot();
record(
  'menu settings opens new tab',
  afterSettings.count === afterDownloads.count + 1 &&
    afterSettings.tabs.some((t) => t.includes('Settings')),
  JSON.stringify(afterSettings.tabs),
);

// Original tab preserved with example.com (still present in the tab list —
// the address bar tracks whichever tab is active, so check the list instead).
const preservedTabs = (await tabsSnapshot()).tabs;
record(
  'original tab preserved',
  preservedTabs.some((t) => t.includes('example.com')),
  JSON.stringify(preservedTabs),
);

// Downloads item actions: Open file and Show in folder icons differ.
// Produce a real completed download first (fast, https, attachment).
await evalJs(
  readFileSync(join(evalsDir, 'navigate.js'), 'utf8').replace(
    'URL_TO_NAVIGATE',
    '"https://codeload.github.com/octocat/Hello-World/zip/refs/heads/master"',
  ),
);
await sleep(4000);
await click('Open Downloads');
await sleep(1000);
const icons = await evalJs(`(() => {
  const buttons = [...document.querySelectorAll('button')].filter(b =>
    ['Open file', 'Show in folder'].includes((b.textContent || '').trim()));
  return buttons.map(b => ({
    label: (b.textContent || '').trim(),
    svg: (b.querySelector('svg')?.innerHTML || '').slice(0, 80),
  }));
})()`);
const openFile = icons.find((i) => i.label === 'Open file');
const showInFolder = icons.find((i) => i.label === 'Show in folder');
record(
  'open file / show in folder icons differ',
  !!openFile && !!showInFolder && openFile.svg !== showInFolder.svg,
  JSON.stringify(icons),
);

console.log(failures === 0 ? 'ALL TOOLBAR CASES PASSED' : `${failures} CASE(S) FAILED`);
process.exitCode = failures === 0 ? 0 : 1;
ws.close();
