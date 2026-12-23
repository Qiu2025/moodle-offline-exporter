import { ALL_SITES, cleanUpExport } from '../access.js';
import { DiskError, StopError } from '../export/common.js';
import { Exporter } from '../export/exporter.js';
import { writeLibrary } from '../export/library.js';
import { t } from '../i18n.js';
import { returnToPage, notify } from './attention.js';
import { $ } from './dom.js';
import { openFolder, folderLoaded } from './folder.js';
import { courseCount } from './format.js';
import { addToHistory } from './history.js';
import { limitMB } from './options.js';
import { chosen, list, page, root } from './page.js';
import { showCounts, updateBar, startStage, progress, showRows, showStatus } from './progress.js';
import { showResults } from './results.js';
import { headline, state, tabTitle, title } from './state.js';

/** @type {Exporter} */
let ex;                   // the export of the current course
let loginTab = 0;         // the tab opened to log in
let wake = () => {};      // retries while the export is paused
let retryPending = false; // wake() was called during a retry
let busy = false, startedAt = 0;

export const resume = () => wake();
export function stop() { if (Date.now() - startedAt > 600) ex.stop(); } // ignore the second click of a double click on Save
// Opens the course so that the user can log in
export async function logIn() {
  if (loginTab && await chrome.tabs.update(loginTab, { active: true }).catch(() => null)) return; // still open
  const me = await chrome.tabs.getCurrent();
  loginTab = (await chrome.tabs.create({ url: ex.rules.courseUrl, index: me.index + 1, openerTabId: me.id })).id;
}
// Continue automatically once the user has logged in, or the network is back
addEventListener('focus', () => wake());
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
addEventListener('online', () => wake());
// Do not wait for the page after login to finish loading, since some never do
chrome.tabs.onUpdated.addListener((id, change, tab) => { if ((change.url || change.status === 'complete') && root && tab.url?.startsWith(root + '/') && !tab.url.startsWith(root + '/login/')) wake(); });

function origins() {
  const u = new URL(root), own = `${u.protocol}//${u.hostname}/*`;
  return $('ext').checked ? [...ALL_SITES, own] : [own]; // list the Moodle site separately, so that its access remains when access to all sites is revoked
}
// Asks for access to the sites of this export. => whether it was granted
async function requestAccess() {
  const allowed = async () => await chrome.permissions.contains({ origins: origins() }) || chrome.permissions.request({ origins: origins() });
  if (await allowed()) return true;
  if (!$('ext').checked) return false;
  $('ext').checked = false; localStorage.others = 'no'; // the user declined access to all sites: save the course without external files, now and in future
  return allowed();
}

// Holds a lock from the first click to the end, so that access is not revoked during an export. The browser may also freeze or
// discard a background tab, but not one that holds a lock
export async function start() {
  if (busy) return;
  busy = true; loginTab = 0; $('hint').textContent = '';
  /** @type {(value?: any) => void} */
  let release;
  let lock;
  await new Promise(held => { lock = navigator.locks.request('export', { mode: 'shared' }, () => { held(); return new Promise(r => { release = r; }); }); });
  try { await run(); }
  finally { busy = false; release(); await lock; cleanUpExport().catch(console.error); }
}
async function run() {
  /** @type {FileSystemDirectoryHandle | null} */
  let dir;
  try {
    await folderLoaded;
    if (!await requestAccess()) { $('hint').textContent = t('needAccess'); return; }
    localStorage.root = root; // only stored once the user has granted access
    dir = await openFolder();
    if (!dir) return;
  } catch (e) {
    // The first prompt was open for too long, so the browser requires another click before showing the next
    if (e.name === 'SecurityError' || /gesture/.test(e.message)) $('hint').textContent = t('oneMore');
    else { state('fail'); document.body.dataset.end = 'bad'; headline(t('notSaved')); showStatus(e.message); $('now').hidden = false; }
    return;
  }
  page.jobs = list.filter(c => chosen.has(c[0])); page.best = page.nth = page.part = 0; updateBar(); showRows([]); showStatus('');
  $('sum').textContent = $('sum').title = ''; document.body.toggleAttribute('data-many', page.jobs.length > 1);
  if (page.jobs.length > 1) title(courseCount(page.jobs.length));
  state('run'); startStage(1); startedAt = Date.now(); if (document.activeElement === document.body) $('go').focus(); // the button that had focus was hidden
  /** @type {Result[]} */
  const results = [];
  const total = { pages: 0, files: 0, bytes: 0, reused: 0 };
  /** @type {ExportUi} */
  const ui = {
    title: text => { if (page.jobs.length < 2) { title(text); $('results').querySelector('b').textContent = text; } }, log: showStatus,
    stats(s) {
      showCounts({ pages: total.pages + s.pages, files: total.files + s.files, bytes: total.bytes + s.bytes, reused: total.reused + s.reused });
      const n = s.pages + s.files; // the total grows as pages are discovered, so progress() never lets the bar move backwards
      progress(n > 1 ? 100 * n / (n + s.left) * Math.min(1, n / 10) : 0);
    },
    preparing: done => { if (done === 0) { startStage(2); showStatus(''); } progress(100 * done); },
    // Resolves when the user returns or clicks, or after 15 seconds
    pause: why => new Promise(r => { if (document.body.dataset.state !== why) { state(why); if (why === 'login') notify(t('expired')); } const timer = setTimeout(() => wake(), 15000), again = retryPending; retryPending = false; wake = () => { wake = () => { retryPending = true; }; clearTimeout(timer); r(); }; if (again) wake(); }),
    resume: () => { if (document.body.dataset.state !== 'run') state('run'); wake = () => {}; retryPending = false; if (loginTab) { returnToPage(loginTab, root); loginTab = 0; } },
  };
  const leave = e => e.preventDefault(); addEventListener('beforeunload', leave);
  const me = await chrome.tabs.getCurrent(); await chrome.tabs.update(me.id, { autoDiscardable: false }).catch(() => {});
  let halted = false;
  for (const [id, label] of page.jobs) {
    if (halted) { results.push({ id, label, error: t('notReached') }); continue; }
    page.nth = results.length; ui.title(label); showRows(results); startStage(1); updateBar(); tabTitle();
    ex = new Exporter({ root, course: id, dir, maxMB: limitMB(), interactive: $('inter').checked, linked: $('ext').checked, ui });
    try { const r = await ex.run(); halted = r.partial; results.push({ id, label, ex, ...r }); }
    catch (e) { console.error(e); halted = e instanceof StopError || e instanceof DiskError; results.push({ id, label, error: e.message }); }
    for (const k in total) total[k] += ex.count[k];
  }
  const kept = await writeLibrary(dir).catch(e => { console.error(e); return null; });
  addToHistory(results, kept?.courses || []); showResults(results, kept, start);
  removeEventListener('beforeunload', leave); chrome.tabs.update(me.id, { autoDiscardable: true }).catch(() => {});
}
