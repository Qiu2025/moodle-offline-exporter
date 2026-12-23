import { t } from '../i18n.js';
import { PAGE_TIMEOUT, LOAD_TIMEOUT, withTimeout } from './common.js';
import { unthrottleTimers, waitUntilReady, snapshot } from './capture.js';

// The background tabs where the pages of the course are loaded
export class Tabs {
  /** @type {number[]} */
  ids = [];
  /** @type {number} */
  group; // tab group that holds them
  /** @type {number[]} */
  guards = []; // rules that block requests in these tabs
  /** @param {Pick<ExportParts, 'rules' | 'stopper'> & { interactive: boolean }} options */
  constructor({ rules, stopper, interactive }) { this.rules = rules; this.stopper = stopper; this.interactive = interactive; }

  async open(windowId) {
    for (let i = 0; i < 3; i++) {
      const tab = await chrome.tabs.create({ url: 'about:blank', active: false, windowId });
      this.ids.push(tab.id); await chrome.tabs.update(tab.id, { autoDiscardable: false, muted: true });
    }
    // Keep them out of the way in a collapsed group
    try {
      this.group = await chrome.tabs.group({ tabIds: /** @type {[number, ...number[]]} */ (this.ids), createProperties: { windowId } });
      await chrome.tabGroups.update(this.group, { title: t('saving'), color: 'orange', collapsed: this.rules.root.startsWith('https:') || /^http:\/\/(localhost|127\.)/.test(this.rules.root) }); // locks require a secure context
    } catch { /* the user is dragging a tab */ }
    // Opening a page can make Moodle save which panels are open, or make an H5P activity send tracking data. Block both
    await this.guard(this.ids, ['main_frame', 'sub_frame'], [{ type: 'block', requestMethods: ['post', 'put', 'patch', 'delete'], resourceTypes: ['xmlhttprequest', 'ping'], regexFilter: '/lib/ajax/service\\.php\\?.*info=[^&]*(user_preference|xapi)|/api/rest/' }]);
  }
  close() { return chrome.tabs.remove(this.ids.splice(0)).catch(() => {}); }
  release() { return chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: this.guards }).catch(() => {}); }

  // Makes the browser block every activity that must not be opened in these tabs. more: additional rules
  async guard(tabIds, resourceTypes, more = []) {
    const { block, allow } = this.rules.filters(this.interactive), from = 1 + Math.floor(Math.random() * 2 ** 30);
    const rules = [...block.map(urlFilter => ({ type: 'block', priority: 1, urlFilter, resourceTypes })), ...allow.map(urlFilter => ({ type: 'allow', priority: 2, urlFilter, resourceTypes })), ...more];
    const old = (await chrome.declarativeNetRequest.getSessionRules()).filter(r => r.condition.tabIds?.some(id => tabIds.includes(id))).map(r => r.id); // left by an interrupted export
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: old, addRules: rules.map(({ type, priority = 3, ...condition }, i) => ({ id: from + i, priority, action: { type }, condition: { tabIds, ...condition } })) });
    this.guards.push(...rules.map((_, i) => from + i));
  }
  // Loads a page and captures it
  async render(tabId, url) {
    const { stopper } = this; stopper.check();
    const whole = await new Promise((resolve, reject) => {
      let started = false;
      const done = f => { chrome.tabs.onUpdated.removeListener(on); signal.removeEventListener('abort', halted); clearTimeout(timer); clearTimeout(early); f(); };
      const on = (id, ch) => { if (id !== tabId) return; if (ch.status === 'loading') { started = true; chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', injectImmediately: true, func: unthrottleTimers }).catch(() => {}); } if (ch.status === 'complete' && started) done(() => resolve(true)); };
      const { signal } = stopper, halted = () => done(() => reject(signal.reason));
      // Capture it even if an image never finishes loading, but not if the tab still shows the previous page
      const shown = async () => { const tab = await chrome.tabs.get(tabId).catch(() => null); return started && tab && !tab.pendingUrl; };
      const early = setTimeout(async () => { if (await shown()) done(() => resolve(false)); }, LOAD_TIMEOUT / 3);
      const timer = setTimeout(async () => { done(await shown() ? () => resolve(false) : () => reject(new Error(t('stalled')))); }, LOAD_TIMEOUT);
      chrome.tabs.onUpdated.addListener(on); signal.addEventListener('abort', halted);
      chrome.tabs.update(tabId, { url }).catch(e => done(() => reject(e)));
    });
    const thaw = setTimeout(() => chrome.tabGroups.update(this.group, { collapsed: false }).catch(() => {}), 20000); // expand the group in case the browser froze the tab anyway
    try {
      const [ready] = await stopper.untilStopped(withTimeout(PAGE_TIMEOUT, chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: waitUntilReady, args: [whole] })));
      const [r] = await stopper.untilStopped(withTimeout(PAGE_TIMEOUT, chrome.scripting.executeScript({ target: { tabId }, func: snapshot })));
      if (!r?.result) throw new Error(t('captureFailed'));
      if (ready?.result?.length > 5) r.result.html = r.result.html.replaceAll(ready.result, '');
      return r.result;
    } finally { clearTimeout(thaw); }
  }
}
