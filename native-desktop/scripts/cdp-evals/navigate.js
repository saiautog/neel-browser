// Navigate the active tab: set the address bar value, then submit its form
// (React handles Enter through the form's onSubmit, not a key handler).
(() => {
  const input = [...document.querySelectorAll('input')].find(
    (i) => i.getAttribute('aria-label') === 'Address and search bar',
  );
  if (!input) return { error: 'no address input' };
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, URL_TO_NAVIGATE);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const form = input.closest('form');
  if (!form) return { error: 'no form' };
  form.requestSubmit();
  return { typed: input.value, submitted: true };
})()
