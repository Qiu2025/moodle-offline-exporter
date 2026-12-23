import { page } from './page.js';

// Switches back to the export page. id: the tab opened to log in, which is closed if it still shows Moodle
export async function returnToPage(id, root) {
  const me = await chrome.tabs.getCurrent();
  await chrome.tabs.update(me.id, { active: true }); chrome.windows.update(me.windowId, { focused: true });
  const tab = id && await chrome.tabs.get(id).catch(() => null);
  if (tab?.url?.startsWith(root + '/')) await chrome.tabs.remove(id).catch(() => {});
}

// Shows a notification if the user is not on this page, when they need to act or the export ends
export async function notify(text) {
  if (document.hasFocus() || Notification.permission !== 'granted') return;
  const n = new Notification(page.name, { body: text, icon: 'icons/128.png', tag: 'export' });
  n.onclick = () => { returnToPage(); n.close(); };
}
