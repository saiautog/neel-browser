// Click the first button matching LABEL (text or aria-label; text may carry
// extra fragments such as keyboard shortcuts, so prefix matching is allowed).
(() => {
  const label = BUTTON_LABEL;
  const normalized = (b) => ((b.getAttribute('aria-label') || b.textContent || '')).trim();
  const button = [...document.querySelectorAll('button')].find(
    (b) =>
      normalized(b) === label ||
      (normalized(b).startsWith(label) && normalized(b).length <= label.length + 12),
  );
  if (!button) {
    const available = [...document.querySelectorAll('button')]
      .map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim())
      .filter(Boolean)
      .slice(0, 20);
    return { error: 'not found', label, available };
  }
  button.click();
  return { clicked: label };
})()
