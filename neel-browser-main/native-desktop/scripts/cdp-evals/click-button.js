// Click the first button matching LABEL (text or aria-label).
(() => {
  const label = BUTTON_LABEL;
  const button = [...document.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') || '').trim() === label ||
           (b.textContent || '').trim() === label,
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
