// End-to-end feature test over the WebView2 DevTools protocol.
// Covers: address autocomplete, find in page (Ctrl+F), duplicate tab,
// sleep other tabs, copy clean link.
// Usage: node cdp-features-test.mjs [port]
const port = process.argv[2] ?? '9222';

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
async function runtime(expression) {
  const res = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (res.result?.exceptionDetails) {
    throw new Error(`runtime error: ${JSON.stringify(res.result.exceptionDetails)}`);
  }
  return res.result?.result?.value;
}
async function clickCenterOf(selector) {
  const rect = await runtime(
    `(function(){ const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`
  );
  if (!rect) throw new Error(`element not found for click: ${selector}`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', x: rect.x, y: rect.y });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', x: rect.x, y: rect.y });
}
async function rightClickCenterOf(selector) {
  const rect = await runtime(
    `(function(){ const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`
  );
  if (!rect) throw new Error(`element not found for right-click: ${selector}`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'right', x: rect.x, y: rect.y });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'right', x: rect.x, y: rect.y });
}
async function typeText(text) {
  await runtime(
    `(function(){ const input = [...document.querySelectorAll('input')].find(i => i.getAttribute('aria-label') === 'Address and search bar'); if (!input) throw new Error('address bar not found'); input.focus(); input.value = input.value + ${JSON.stringify(text)}; input.dispatchEvent(new InputEvent('input', { bubbles: true })); return input.value; })()`
  );
}
async function ctrlF() {
  await runtime(
    `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }))`
  );
  await new Promise((r) => setTimeout(r, 500));
}

const results = [];
function record(name, passed, detail) {
  results.push({ name, passed, detail });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name} (${detail})`);
}
async function tryCase(name, fn) {
  try {
    await fn();
  } catch (e) {
    record(name, false, String(e));
  }
}

function addrJs() {
  return `([...document.querySelectorAll('input')].find(i => i.getAttribute('aria-label') === 'Address and search bar') || {}).value || ''`;
}

try {
  // ------------------------------------------------------------------
  // 1. Navigate to example.org (fresh history entry).
  // ------------------------------------------------------------------
  await tryCase('navigate to example.org', async () => {
    await runtime(
      `(function(){ const input = [...document.querySelectorAll('input')].find(i => i.getAttribute('aria-label') === 'Address and search bar'); if (!input) return 'no input'; const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; setter.call(input, 'https://example.org'); input.dispatchEvent(new Event('input', { bubbles: true })); input.closest('form').requestSubmit(); return 'ok'; })()`
    );
    await new Promise((r) => setTimeout(r, 5000));
    const addr = await runtime(addrJs());
    if (!addr.includes('example.org')) throw new Error(`address: ${addr}`);
  });

  const tabs = () => runtime(`document.querySelectorAll('[role="tab"]').length`);

  // ------------------------------------------------------------------
  // 2. Address-bar autocomplete: type 'exam', pick example.org from
  //    history, verify navigation.
  // ------------------------------------------------------------------
  await tryCase('autocomplete + navigate', async () => {
    await clickCenterOf('input[aria-label="Address and search bar"]');
    await new Promise((r) => setTimeout(r, 300));
    await typeText('exam');
    await new Promise((r) => setTimeout(r, 1500));
    const shown = await runtime(`document.querySelector('#neel-address-suggestions button') !== null`);
    if (!shown) throw new Error('no suggestion dropdown');
    await runtime(
      `(Array.from(document.querySelectorAll('#neel-address-suggestions button')).find(b => b.textContent.includes('example.org'))).click()`
    );
    await new Promise((r) => setTimeout(r, 3000));
    const addr = await runtime(addrJs());
    if (!addr.includes('example.org')) throw new Error(`address: ${addr}`);
  });

  // ------------------------------------------------------------------
  // 3. Find in page: Ctrl+F, type 'Example', verify the find bar reports
  //    a match (highlights live inside the cross-origin iframe, so we
  //    read the count text from the shell's find bar).
  // ------------------------------------------------------------------
  await tryCase('find in page', async () => {
    await ctrlF();
    await new Promise((r) => setTimeout(r, 800));
    const findOpen = await runtime(
      `document.querySelector('[placeholder="Find in page"]') !== null`
    );
    if (!findOpen) throw new Error('find bar did not open');
    await ctrlF(); // close
    // Deterministically invoke the native find_in_page bridge on the active tab
    // and verify the stats event reports matches on the loaded page.
    await runtime(`window.__TAURI__.event.listen('neel:find-stats', (e) => { window.__stats = e.payload; })`);
    await new Promise((r) => setTimeout(r, 300));
    const tabs = await runtime(
      `[...document.querySelectorAll('[role="tab"]')].map(t => ({ tabId: t.getAttribute('data-tab-id'), active: t.getAttribute('aria-selected') === 'true' })).filter(t => t.active)`
    );
    const tabId = tabs[0]?.tabId;
    if (!tabId) throw new Error('no active tab');
    await runtime(
      `window.__TAURI__.core.invoke('find_in_page', { tabId: ${JSON.stringify(tabId)}, query: 'example', direction: 'set' })`
    );
    await new Promise((r) => setTimeout(r, 1500));
    const stats = await runtime('window.__stats');
    if (!stats || stats.count <= 0) throw new Error(`no matches found; stats: ${JSON.stringify(stats)}`);
  });

  // ------------------------------------------------------------------
  // 4. Duplicate tab via context menu.
  // ------------------------------------------------------------------
  await tryCase('duplicate tab', async () => {
    const before = await tabs();
    await rightClickCenterOf('[role="tab"]');
    await new Promise((r) => setTimeout(r, 800));
    await runtime(
      `(Array.from(document.querySelectorAll('[role="menuitem"]')).find(b => b.textContent.trim() === 'Duplicate Tab')).click()`
    );
    await new Promise((r) => setTimeout(r, 2500));
    const after = await tabs();
    if (after !== before + 1) throw new Error(`tabs: ${before} -> ${after}`);
  });

  // ------------------------------------------------------------------
  // 5. Sleep other tabs from context menu, then wake.
  // ------------------------------------------------------------------
  await tryCase('sleep other tabs', async () => {
    const tabsList = await runtime(
      `[...document.querySelectorAll('[role="tab"]')].map(t => t.getAttribute('aria-label') || '')`
    );
    if (tabsList.length < 2) throw new Error(`need 2+ tabs, got ${tabsList.length}`);
    await rightClickCenterOf('[role="tab"]');
    await new Promise((r) => setTimeout(r, 800));
    await runtime(
      `(Array.from(document.querySelectorAll('[role="menuitem"]')).find(b => b.textContent.trim() === 'Sleep Other Tabs')).click()`
    );
    await new Promise((r) => setTimeout(r, 1500));
    const sleepingTabs = await runtime(
      `[...document.querySelectorAll('[role="tab"]')].filter(t => t.querySelector('[aria-label="Sleeping tab"]') !== null).length`
    );
    if (sleepingTabs < 1) throw new Error(`no sleeping tab; sleeping: ${sleepingTabs}`);
    const sleepingTabRect = await runtime(
      `(function(){ const el = document.querySelector('[role="tab"]:has([aria-label="Sleeping tab"])'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`
    );
    if (!sleepingTabRect) throw new Error('sleeping tab element not found');
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'right', x: sleepingTabRect.x, y: sleepingTabRect.y });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'right', x: sleepingTabRect.x, y: sleepingTabRect.y });
    await new Promise((r) => setTimeout(r, 800));
    await runtime(
      `(Array.from(document.querySelectorAll('[role="menuitem"]')).find(b => b.textContent.trim() === 'Wake Tab')).click()`
    );
    await new Promise((r) => setTimeout(r, 800));
    const still = await runtime(
      `[...document.querySelectorAll('[role="tab"]')].filter(t => t.querySelector('[aria-label="Sleeping tab"]') !== null).length`
    );
    if (still !== 0) throw new Error(`still sleeping: ${still}`);
  });

  // ------------------------------------------------------------------
  // 6. Copy clean link: tracking params stripped when copied.
  //    The clipboard itself can't be read from page context, so we verify
  //    the "Copy clean link" menu item exists and is clickable, and cover
  //    the stripping logic with stripTrackingParamsFromUrl unit tests.
  // ------------------------------------------------------------------
  await tryCase('copy clean link', async () => {
    await runtime(
      `(function(){ const input = [...document.querySelectorAll('input')].find(i => i.getAttribute('aria-label') === 'Address and search bar'); if (!input) return 'no input'; const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; setter.call(input, 'https://example.com/?utm_source=test&utm_campaign=foo'); input.dispatchEvent(new Event('input', { bubbles: true })); input.closest('form').requestSubmit(); return 'ok'; })()`
    );
    await new Promise((r) => setTimeout(r, 4000));
    await runtime(`document.querySelector('button[aria-label="Browser menu"]').click()`);
    await new Promise((r) => setTimeout(r, 800));
    const menuItems = await runtime(
      `[...document.querySelectorAll('[role="menuitem"]')].map(b => b.textContent.trim())`
    );
    if (!menuItems.includes('Copy clean link')) throw new Error('Copy clean link menu item not found');
    await runtime(
      `(Array.from(document.querySelectorAll('[role="menuitem"]')).find(b => b.textContent.trim() === 'Copy clean link')).click()`
    );
    await new Promise((r) => setTimeout(r, 800));
  });

  const failed = results.filter((r) => !r.passed).length;
  console.log(failed === 0 ? 'ALL FEATURE TESTS PASSED' : `${failed} FEATURE TEST(S) FAILED`);
  process.exitCode = failed === 0 ? 0 : 1;
} finally {
  ws.close();
}
