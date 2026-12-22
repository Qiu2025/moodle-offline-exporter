// Access to every site, which only "Include external files" needs, and only while exporting
export const EVERYWHERE = ['http://*/*', 'https://*/*'];

// Gives it back, and takes away the rules for the tabs, unless an export is running: the last one may have been cut short
export async function giveBack() {
  if ((await navigator.locks.query()).held.some(l => l.name === 'export')) return;
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  if (rules.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: rules.map(r => r.id) });
  if (await chrome.permissions.contains({ origins: EVERYWHERE })) await chrome.permissions.remove({ origins: EVERYWHERE });
}
