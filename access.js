// Access to all sites. Only the "Include external files" option needs it, and only during an export
export const ALL_SITES = ['http://*/*', 'https://*/*'];

// Cleans up after an export, which may have been interrupted: closes its tabs, removes its request rules and revokes
// access to all sites. Does nothing while an export is running
export const cleanUpExport = () => navigator.locks.request('export', { ifAvailable: true }, async lock => {
  if (!lock) return;
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  const tabs = new Set(rules.filter(r => r.condition.resourceTypes?.includes('main_frame')).flatMap(r => r.condition.tabIds));
  await Promise.all([...tabs].map(id => chrome.tabs.remove(id).catch(() => {})));
  if (rules.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: rules.map(r => r.id) });
  if (await chrome.permissions.contains({ origins: ALL_SITES })) await chrome.permissions.remove({ origins: ALL_SITES });
});
