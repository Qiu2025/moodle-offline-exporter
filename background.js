// On a click on the toolbar icon: look at the page in the tab, then open the export page.
import { detect } from './detect.js';
import { giveBack } from './access.js';

chrome.runtime.onStartup.addListener(giveBack);
chrome.tabs.onRemoved.addListener(() => setTimeout(giveBack, 500)); // the export page may have been closed halfway

// The names of the user's courses go to the page by message: its address would leave them in the browser's history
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
