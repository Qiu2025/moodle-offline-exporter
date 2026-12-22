// Access to every site, which only "Include external files" needs, and only while exporting
export const EVERYWHERE = ['http://*/*', 'https://*/*'];

// Gives it back unless an export is running, however the last one ended
export async function giveBack() {
  if ((await navigator.locks.query()).held.some(l => l.name === 'export')) return;
  if (await chrome.permissions.contains({ origins: EVERYWHERE })) await chrome.permissions.remove({ origins: EVERYWHERE });
}
