// Opens a saved copy in a tab at once: a page of the extension cannot open index.html itself, so copy.html shows it.

// What the browser keeps for the extension besides the options: the folders
export const store = (mode, work) => new Promise((ok, no) => {
  const open = indexedDB.open('export', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('kept');
  open.onerror = () => no(open.error);
  open.onsuccess = () => { const r = work(open.result.transaction('kept', mode).objectStore('kept')); r.onsuccess = () => { ok(r.result); open.result.close(); }; r.onerror = () => no(r.error); };
});

// dir: the folder the user chose. folder: that of a course in it, or nothing for the list of courses
export async function openCopy(dir, folder = '') {
  await store('readwrite', s => s.put(dir, 'copy'));
  const me = await chrome.tabs.getCurrent();
  await chrome.tabs.create({ url: 'copy.html?' + new URLSearchParams({ folder }), index: me.index + 1 });
}
