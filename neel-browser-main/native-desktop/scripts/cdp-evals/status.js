// Current UI + download state snapshot.
(() => {
  const input = [...document.querySelectorAll('input')].find(
    (i) => i.getAttribute('aria-label') === 'Address and search bar',
  );
  const dialog = document.querySelector('[role="dialog"]');
  const buttons = [...document.querySelectorAll('button')]
    .map((b) => (b.textContent || '').trim())
    .filter((t) => ['Pause', 'Resume', 'Cancel', 'Open Downloads'].includes(t));
  let downloads = null;
  try {
    downloads = JSON.parse(localStorage.getItem('neel.downloads.v1') || '[]').map((d) => ({
      name: d.fileName,
      status: d.status,
      got: d.receivedBytes,
      total: d.totalBytes,
    }));
  } catch (e) {
    downloads = String(e);
  }
  return {
    address: input ? input.value : null,
    dialogOpen: !!dialog,
    dialogText: dialog ? dialog.innerText.slice(0, 240) : null,
    buttons,
    downloads,
  };
})()
