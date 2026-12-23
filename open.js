// Opens a saved copy in a tab. An extension page cannot open index.html from the folder directly, so copy.html shows it.

// Folder handles are kept in IndexedDB, since localStorage can only store strings
export const store = (mode, work) => new Promise((ok, no) => {
  const open = indexedDB.open('export', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('kept');
  open.onerror = () => no(open.error);
  open.onsuccess = () => { const r = work(open.result.transaction('kept', mode).objectStore('kept')); r.onsuccess = () => { ok(r.result); open.result.close(); }; r.onerror = () => no(r.error); };
});

// dir: the folder the user chose. folder: the course folder inside it, or empty for the course list
export async function openCopy(dir, folder = '') {
  await store('readwrite', s => s.put(dir, 'copy'));
  const me = await chrome.tabs.getCurrent();
  await chrome.tabs.create({ url: 'copy.html?' + new URLSearchParams({ folder }), index: me.index + 1 });
}
