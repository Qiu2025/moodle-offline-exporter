// When the toolbar icon is clicked, inspects the current tab and opens the export page.
import { detect } from './detect.js';
import { cleanUpExport } from './access.js';

chrome.runtime.onStartup.addListener(cleanUpExport);
chrome.tabs.onRemoved.addListener(() => setTimeout(cleanUpExport, 500)); // the export page may have been closed during an export

// Course names are sent to the export page in a message, because putting them in its URL would leave them in the browser history
const waiting = new Map();
chrome.runtime.onMessage.addListener((from, sender, answer) => { answer(waiting.get(from)); waiting.delete(from); });

chrome.action.onClicked.addListener(async (tab) => {
  /** @type {Record<string, any>} */
  let info = { error: 'not-moodle' };
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: detect });
    if (r && r.result) info = r.result;
  } catch { /* pages that cannot be scripted, such as chrome:// */ }
  const { list, ...rest } = info;
  if (list) { rest.from = crypto.randomUUID(); waiting.set(rest.from, list); }
  chrome.tabs.create({ url: 'app.html?' + new URLSearchParams(rest), index: tab.index + 1 });
});
