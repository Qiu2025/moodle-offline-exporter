// Messages from _locales, where English is the only language. Dates and numbers use the language of the messages, not of the browser.
export const t = (key, ...args) => chrome.i18n.getMessage(key, args.map(String));

export function translatePage() {
  document.documentElement.lang = t('lang');
  for (const el of document.querySelectorAll('[data-text]')) el.textContent = t(el.dataset.text);
  for (const el of document.querySelectorAll('[data-title]')) el.title = t(el.dataset.title);
  for (const el of document.querySelectorAll('[data-label]')) el.setAttribute('aria-label', t(el.dataset.label));
}
