import { homeFor } from '../export/state.js';
import { t } from '../i18n.js';
import { store } from '../open.js';
import { $ } from './dom.js';
import { chosen, page, root } from './page.js';
import { placeName, prepare, state } from './state.js';

/** @type {string | null} */
let copyOf = null; // the course whose own copy was chosen as the folder, which is not remembered for others

// The folder is remembered, so that the next export takes one click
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
// The folder of a copy can only be used for its own course
export async function ownPlace() { if (copyOf && (chosen.size > 1 || !chosen.has(copyOf))) { copyOf = null; setPlace(await store('readonly', s => s.get('folder'))); } }
// The chosen folder, if it still exists and the user allows access to it
export async function openPlace() {
  if (await page.place.requestPermission({ mode: 'readwrite' }) !== 'granted') { $('hint').textContent = t('needFolder'); return null; }
  try { await page.place.keys().next(); return page.place; } catch { const gone = placeName(); state('idle'); setPlace(null); $('hint').textContent = t('folderGone', gone); return null; } // moved or deleted
}
$('change').onclick = () => choosePlace().catch(refused);
// Closed without choosing a folder. The browser may have rejected it, which it does not report
export function refused(e) { if (e.name !== 'AbortError') console.error(e); $('hint').textContent = page.place ? '' : t('newFolder'); }
export const ready = store('readonly', s => s.get('folder')).then(setPlace).catch(() => {});
