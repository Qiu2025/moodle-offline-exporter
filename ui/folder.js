import { homeFor } from '../export/state.js';
import { t } from '../i18n.js';
import { store } from '../open.js';
import { $ } from './dom.js';
import { chosen, page, root } from './page.js';
import { placeName, prepare, state } from './state.js';

/** @type {string | null} */
let copyOf = null; // id of the course whose own folder was chosen as the destination. That choice is not remembered for other courses

// Updates the page after the folder changes
function setPlace(dir) {
  page.place = dir || null; prepare();
}
let picking = false;
export async function choosePlace() {
  if (picking) return;
  picking = true; $('hint').textContent = '';
  const dir = await window.showDirectoryPicker({ id: 'moodle', mode: 'readwrite', startIn: 'documents' }).finally(() => { picking = false; });
  const home = await homeFor(dir, chosen.size === 1 && `${root}/course/view.php?id=${[...chosen][0]}`);
  if (!home) { $('hint').textContent = t('courseFolder', dir.name); return; }
  copyOf = await home.getFileHandle('export-data.json').then(() => [...chosen][0], () => null);
  if (!copyOf) await store('readwrite', s => s.put(home, 'folder')).catch(console.error);
  setPlace(home);
}
// A course folder can only be used for that course, so go back to the remembered folder if the selection changes
export async function ownPlace() { if (copyOf && (chosen.size > 1 || !chosen.has(copyOf))) { copyOf = null; setPlace(await store('readonly', s => s.get('folder'))); } }
// => the chosen folder, or null if it no longer exists or the user denies access to it
export async function openPlace() {
  if (await page.place.requestPermission({ mode: 'readwrite' }) !== 'granted') { $('hint').textContent = t('needFolder'); return null; }
  try { await page.place.keys().next(); return page.place; } catch { const gone = placeName(); state('idle'); setPlace(null); $('hint').textContent = t('folderGone', gone); return null; } // moved or deleted
}
$('change').onclick = () => choosePlace().catch(refused);
// Handles a folder picker that was closed without a choice. The browser may have rejected the folder, but it does not say so
export function refused(e) { if (e.name !== 'AbortError') console.error(e); $('hint').textContent = page.place ? '' : t('newFolder'); }
export const ready = store('readonly', s => s.get('folder')).then(setPlace).catch(() => {});
