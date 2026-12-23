import { destinationFor } from '../export/state.js';
import { t } from '../i18n.js';
import { store } from '../open.js';
import { $ } from './dom.js';
import { chosen, page, root } from './page.js';
import { folderName, showSelection, state } from './state.js';

/** @type {string | null} */
let courseFolderId = null; // id of the course whose own folder was chosen as the destination. That choice is not remembered for other courses

// Updates the page after the folder changes
function setFolder(dir) {
  page.folder = dir || null; showSelection();
}
let picking = false;
export async function chooseFolder() {
  if (picking) return;
  picking = true; $('hint').textContent = '';
  const dir = await window.showDirectoryPicker({ id: 'moodle', mode: 'readwrite', startIn: 'documents' }).finally(() => { picking = false; });
  const home = await destinationFor(dir, chosen.size === 1 && `${root}/course/view.php?id=${[...chosen][0]}`);
  if (!home) { $('hint').textContent = t('courseFolder', dir.name); return; }
  courseFolderId = await home.getFileHandle('export-data.json').then(() => [...chosen][0], () => null);
  if (!courseFolderId) await store('readwrite', s => s.put(home, 'folder')).catch(console.error);
  setFolder(home);
}
// A course folder can only be used for that course, so go back to the remembered folder if the selection changes
export async function resetCourseFolder() { if (courseFolderId && (chosen.size > 1 || !chosen.has(courseFolderId))) { courseFolderId = null; setFolder(await store('readonly', s => s.get('folder'))); } }
// => the chosen folder, or null if it no longer exists or the user denies access to it
export async function openFolder() {
  if (await page.folder.requestPermission({ mode: 'readwrite' }) !== 'granted') { $('hint').textContent = t('needFolder'); return null; }
  try { await page.folder.keys().next(); return page.folder; } catch { const gone = folderName(); state('idle'); setFolder(null); $('hint').textContent = t('folderGone', gone); return null; } // moved or deleted
}
$('change').onclick = () => chooseFolder().catch(handlePickerError);
// Handles a folder picker that was closed without a choice. The browser may have rejected the folder, but it does not say so
export function handlePickerError(e) { if (e.name !== 'AbortError') console.error(e); $('hint').textContent = page.folder ? '' : t('newFolder'); }
export const folderLoaded = store('readonly', s => s.get('folder')).then(setFolder).catch(() => {});
