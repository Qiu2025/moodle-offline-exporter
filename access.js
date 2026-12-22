// Access to every site, which only "Include external files" needs, and only while exporting
export const EVERYWHERE = ['http://*/*', 'https://*/*'];

// Gives it back, and takes away the rules for the tabs of an export and the tabs, unless one is running: the last
// one may have been cut short
export const giveBack = () => navigator.locks.request('export', { ifAvailable: true }, async lock => {
  if (!lock) return;
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  const tabs = new Set(rules.filter(r => r.condition.resourceTypes?.includes('main_frame')).flatMap(r => r.condition.tabIds));
  await Promise.all([...tabs].map(id => chrome.tabs.remove(id).catch(() => {})));
  if (rules.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: rules.map(r => r.id) });
  if (await chrome.permissions.contains({ origins: EVERYWHERE })) await chrome.permissions.remove({ origins: EVERYWHERE });
});
