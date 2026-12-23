import { page } from './page.js';

// Returns to this page. id: the tab opened to log in, which is closed unless it shows something else by now
export async function comeBack(id, root) {
  const me = await chrome.tabs.getCurrent();
  await chrome.tabs.update(me.id, { active: true }); chrome.windows.update(me.windowId, { focused: true });
  const tab = id && await chrome.tabs.get(id).catch(() => null);
  if (tab?.url?.startsWith(root + '/')) await chrome.tabs.remove(id).catch(() => {});
}

// The user is probably somewhere else: notify them when they are needed, and when the export ends
export async function tell(text) {
  if (document.hasFocus() || Notification.permission !== 'granted') return;
  const n = new Notification(page.name, { body: text, icon: 'icons/128.png', tag: 'export' });
  n.onclick = () => { comeBack(); n.close(); };
}
