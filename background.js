// On a click on the toolbar icon: look at the page in the tab, then open the export page.
import { detect } from './detect.js';

chrome.action.onClicked.addListener(async (tab) => {
  let info = { error: 'not-moodle' };
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: detect });
    if (r && r.result) info = r.result;
  } catch { /* pages that cannot be scripted, such as chrome:// */ }
  chrome.tabs.create({ url: 'app.html?' + new URLSearchParams(info), index: tab.index + 1 });
});
