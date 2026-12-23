import { EVERYWHERE, giveBack } from '../access.js';
import { DiskError, StopError } from '../export/common.js';
import { Exporter } from '../export/exporter.js';
import { writeLibrary } from '../export/library.js';
import { t } from '../i18n.js';
import { comeBack, tell } from './attention.js';
import { $ } from './dom.js';
import { openPlace, ready } from './folder.js';
import { coursesOf } from './format.js';
import { remember } from './history.js';
import { limitMB } from './options.js';
import { chosen, list, page, root } from './page.js';
import { counts, meter, phase, progress, rows, say } from './progress.js';
import { finish } from './results.js';
import { headline, state, tabTitle, title } from './state.js';

/** @type {Exporter} */
let ex;               // the export of the current course
let away = 0;         // the tab opened to log in
let wake = () => {};  // retries while the export is paused
let knocked = false;  // wake() was called during a retry
let busy = false, began = 0;

export const resume = () => wake();
export function stop() { if (Date.now() - began > 600) ex.stop(); } // ignore the second click of a double click on Save
// Opens the course so that the user can log in
export async function logIn() {
  if (away && await chrome.tabs.update(away, { active: true }).catch(() => null)) return; // still open
  const me = await chrome.tabs.getCurrent();
  away = (await chrome.tabs.create({ url: ex.rules.courseUrl, index: me.index + 1, openerTabId: me.id })).id;
}
// Continue automatically once the user has logged in, or the network is back
addEventListener('focus', () => wake());
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
addEventListener('online', () => wake());
// Do not wait for the page after login to finish loading, since some never do
chrome.tabs.onUpdated.addListener((id, change, tab) => { if ((change.url || change.status === 'complete') && root && tab.url?.startsWith(root + '/') && !tab.url.startsWith(root + '/login/')) wake(); });

function origins() {
  const u = new URL(root), own = `${u.protocol}//${u.hostname}/*`;
  return $('ext').checked ? [...EVERYWHERE, own] : [own]; // list the Moodle site separately, so that its access remains when access to all sites is revoked
}
// Asks for access to the sites of this export. => whether it was granted
async function access() {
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
  busy = true; away = 0; $('hint').textContent = '';
  /** @type {(value?: any) => void} */
  let release;
  let lock;
  await new Promise(held => { lock = navigator.locks.request('export', { mode: 'shared' }, () => { held(); return new Promise(r => { release = r; }); }); });
  try { await run(); }
  finally { busy = false; release(); await lock; giveBack().catch(console.error); }
}
async function run() {
  /** @type {FileSystemDirectoryHandle | null} */
  let dir;
  try {
    await ready;
    if (!await access()) { $('hint').textContent = t('needAccess'); return; }
    localStorage.root = root; // only stored once the user has granted access
    dir = await openPlace();
    if (!dir) return;
  } catch (e) {
    // The first prompt was open for too long, so the browser requires another click before showing the next
    if (e.name === 'SecurityError' || /gesture/.test(e.message)) $('hint').textContent = t('oneMore');
    else { state('fail'); document.body.dataset.end = 'bad'; headline(t('notSaved')); say(e.message); $('now').hidden = false; }
    return;
  }
  page.jobs = list.filter(c => chosen.has(c[0])); page.best = page.nth = page.part = 0; meter(); rows([]); say('');
  $('sum').textContent = $('sum').title = ''; document.body.toggleAttribute('data-many', page.jobs.length > 1);
  if (page.jobs.length > 1) title(coursesOf(page.jobs.length));
  state('run'); phase(1); began = Date.now(); if (document.activeElement === document.body) $('go').focus(); // the button that had focus was hidden
  /** @type {Result[]} */
  const results = [];
  const total = { pages: 0, files: 0, bytes: 0, reused: 0 };
  /** @type {ExportUi} */
  const ui = {
    title: text => { if (page.jobs.length < 2) { title(text); $('results').querySelector('b').textContent = text; } }, log: say,
    stats(s) {
      counts({ pages: total.pages + s.pages, files: total.files + s.files, bytes: total.bytes + s.bytes, reused: total.reused + s.reused });
      const n = s.pages + s.files; // the total grows as pages are discovered, so progress() never lets the bar move backwards
      progress(n > 1 ? 100 * n / (n + s.left) * Math.min(1, n / 10) : 0);
    },
    preparing: done => { if (done === 0) { phase(2); say(''); } progress(100 * done); },
    // Resolves when the user returns or clicks, or after 15 seconds
    pause: why => new Promise(r => { if (document.body.dataset.state !== why) { state(why); if (why === 'login') tell(t('expired')); } const timer = setTimeout(() => wake(), 15000), again = knocked; knocked = false; wake = () => { wake = () => { knocked = true; }; clearTimeout(timer); r(); }; if (again) wake(); }),
    resume: () => { if (document.body.dataset.state !== 'run') state('run'); wake = () => {}; knocked = false; if (away) { comeBack(away, root); away = 0; } },
  };
  const leave = e => e.preventDefault(); addEventListener('beforeunload', leave);
  const me = await chrome.tabs.getCurrent(); await chrome.tabs.update(me.id, { autoDiscardable: false }).catch(() => {});
  let halted = false;
  for (const [id, label] of page.jobs) {
    if (halted) { results.push({ id, label, error: t('notReached') }); continue; }
    page.nth = results.length; ui.title(label); rows(results); phase(1); meter(); tabTitle();
    ex = new Exporter({ root, course: id, dir, maxMB: limitMB(), interactive: $('inter').checked, linked: $('ext').checked, ui });
    try { const r = await ex.run(); halted = r.partial; results.push({ id, label, ex, ...r }); }
    catch (e) { console.error(e); halted = e instanceof StopError || e instanceof DiskError; results.push({ id, label, error: e.message }); }
    for (const k in total) total[k] += ex.count[k];
  }
  const kept = await writeLibrary(dir).catch(e => { console.error(e); return null; });
  remember(results, kept?.courses || []); finish(results, kept, start);
  removeEventListener('beforeunload', leave); chrome.tabs.update(me.id, { autoDiscardable: true }).catch(() => {});
}
