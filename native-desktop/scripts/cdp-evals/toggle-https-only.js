// Toggle the "HTTPS-Only mode" switch. Target state via WANTED_STATE (true/false).
(() => {
  const wanted = WANTED_STATE;
  const sw = [...document.querySelectorAll('[role="switch"], button')].find(
    (el) => (el.getAttribute('aria-label') || '').trim() === 'HTTPS-Only mode',
  );
  if (!sw) return { error: 'switch not found' };
  const before = sw.getAttribute('aria-checked');
  const isOn = before === 'true' || before === '' || sw.dataset && sw.dataset.state === 'checked';
  if ((before === 'true') !== wanted) {
    sw.click();
    return { clicked: true, before, wanted };
  }
  return { clicked: false, before, wanted };
})()
