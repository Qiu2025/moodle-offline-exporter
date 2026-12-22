import { Exporter, StopError, DiskError, writeLibrary, homeFor } from './crawler.js';
import { t, translatePage } from './i18n.js';
import { detect } from './detect.js';

const $ = id => document.getElementById(id);
const q = new URLSearchParams(location.search);
const root = q.get('root'), course = q.get('course');
let list = []; // the user's courses: [id, name]
try { list = JSON.parse(q.get('list') || '[]'); } catch { /* a damaged address: only the open course is offered */ }
if (course && !list.some(c => c[0] === course)) list.unshift([course, q.get('name') || `Moodle ${course}`]);
const chosen = new Set((q.get('pick') || course || '').split(',').filter(id => list.some(c => c[0] === id)));
const LOOK = { // state -> [icon, name of the button]
  none: ['i-page', t('openMoodle')], idle: ['i-save', t('save')], run: ['i-save', t('stop')],
  folder: ['i-folder', t('chooseFolder')],
  login: ['i-login', t('login')], offline: ['i-wifi', t('offline')], done: ['i-done', t('done')], fail: ['i-retry', t('retry')],
};
let openMoodle, ex, wake = () => {}, best = 0, name = '', place = null; // place: the folder chosen the last time

function state(s) {
  document.body.dataset.state = s;
  const [icon, label] = LOOK[s];
  $('glyph').setAttribute('href', '#' + icon);
  const start = s === 'idle' || s === 'folder';
  $('go').setAttribute('aria-label', label); $('go').title = start || s === 'none' ? '' : label; $('go-text').textContent = $('status').textContent = label;
  $('go').disabled = s === 'done'; $('connect').hidden = s !== 'none'; $('scene').toggleAttribute('hidden', s !== 'none');
  if (!start) $('courses').hidden = $('more').hidden = true;
  $('options').hidden = !start;
  $('hint').textContent = s === 'none' ? t('openCourseHint') : '';
  $('progress').hidden = start || s === 'none';
  tabTitle();
}
const ring = p => { $('bar').style.strokeDashoffset = 100 - p; };
const title = text => { $('title').textContent = name = text; tabTitle(); };
// The tab shows how it is going, since the user is probably in another one
function tabTitle() {
  const s = document.body.dataset.state;
  document.title = ({ run: `${Math.floor(best)}% · `, login: '⚠ ', offline: '⚠ ', fail: '⚠ ', done: '✓ ' }[s] || '') + name;
}

translatePage();

// Light or dark: as the system says, until the user chooses
$('theme').onclick = () => {
  const dark = (localStorage.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  document.documentElement.dataset.theme = localStorage.theme = dark ? 'light' : 'dark';
};

// Opened outside Moodle: go on by itself as soon as a tab shows one that the extension has access to
async function findMoodle() {
  let gone = false, called = false; // called: the user opened Moodle from here, so bring them back
  const tried = new Map(); // tab -> its address and when to look at it again
  const inspect = async tab => {
    const last = tried.get(tab.id);
    if (last && last.url === tab.url && last.until > Date.now()) return false;
    tried.set(tab.id, { url: tab.url, until: Date.now() + 8000 }); // a tab that is frozen or in between pages may never answer
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', injectImmediately: true, func: detect }).catch(() => []);
    if (gone || !r?.result?.root) return false;
    gone = true;
    if (called) { const me = await chrome.tabs.getCurrent(); chrome.tabs.update(me.id, { active: true }); chrome.windows.update(me.windowId, { focused: true }); }
    location.replace('app.html?' + new URLSearchParams(r.result)); return true;
  };
  // Every tab on its own, so that one that does not answer does not hold up the rest. True as soon as one shows Moodle
  const look = async () => {
    const known = (await chrome.permissions.getAll()).origins.filter(o => !/^(\*|https?):\/\/\*\//.test(o));
    const tabs = known.length ? await chrome.tabs.query({ url: known, discarded: false }) : [];
    return Promise.any(tabs.sort((a, b) => b.lastAccessed - a.lastAccessed).map(t => inspect(t).then(ok => ok || Promise.reject()))).catch(() => false);
  };
  chrome.tabs.onUpdated.addListener((id, change) => { if (change.status || change.url) { tried.delete(id); look(); } });
  const soon = () => Promise.race([look(), new Promise(r => setTimeout(r, 2500))]);
  addEventListener('focus', look); setInterval(look, 1500); // a login goes through several pages, and some never finish loading
  // Without access the browser does not tell which pages are open, so ask for it for this one address
  $('address').value = (localStorage.root || '').replace(/^https:\/\//, '');
  $('address').oninput = () => $('address').setCustomValidity('');
  openMoodle = async () => {
    const typed = $('address').value.trim(); let u;
    try { u = new URL(/^https?:\/\//i.test(typed) ? typed : 'https://' + typed); } catch { /* shown below */ }
    if (!u || !/\.|^localhost$/.test(u.hostname)) { $('address').setCustomValidity(t('badAddress')); $('address').reportValidity(); return; }
    if (!await chrome.permissions.request({ origins: [`${u.protocol}//${u.hostname}/*`] })) return;
    called = true; tried.clear(); if (await soon()) return;
    $('hint').textContent = t('openMoodleHint');
    chrome.tabs.create({ url: u.href === localStorage.root + '/' || u.href === localStorage.root ? localStorage.root + '/my/' : u.href });
  };
  $('connect').onsubmit = e => { e.preventDefault(); openMoodle(); };
  // Shown only if there is no Moodle to go on with, so that it does not flash by
  if (await soon()) return;
  title(t('openCourse')); state('none');
}

// The user is probably somewhere else: tell them when they are needed, and when it is over
async function tell(text) {
  if (document.hasFocus() || Notification.permission !== 'granted') return;
  const me = await chrome.tabs.getCurrent(), n = new Notification(name, { body: text, icon: 'icons/128.png', tag: 'export' });
  n.onclick = () => { chrome.tabs.update(me.id, { active: true }); chrome.windows.update(me.windowId, { focused: true }); n.close(); };
}

// What was exported from this browser, the latest first. It stays here, and can be cleared
function past() { try { return JSON.parse(localStorage.history) || []; } catch { return []; } }
function day(date) { return new Date(date).toLocaleDateString(document.documentElement.lang, { day: 'numeric', month: 'short', year: new Date(date).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); }
function remember(results, courses) {
  const all = past(), date = new Date().toISOString();
  for (const r of results) if (r.ex) {
    const { pages, files, bytes, reused } = r.ex.count;
    all.push({ root, id: r.id, name: r.label, date, folder: place?.name || r.folder, pages, files, reused, mb: +(bytes / 1048576).toFixed(1), fresh: r.fresh, failed: r.failed, partial: r.partial });
  }
  // Those that were in the folder from before there was a history
  for (const c of courses) if (!all.some(e => e.root === c.root && e.id === c.id)) all.push(c);
  localStorage.history = JSON.stringify(all.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 100));
}
function showPast() {
  const all = past(), busy = /^(run|login|offline)$/.test(document.body.dataset.state);
  $('no-history').hidden = all.length; $('forget').hidden = !all.length;
  $('entries').replaceChildren(...all.map(e => {
    const li = document.createElement('li'), b = document.createElement('button'), n = document.createElement('b'), when = document.createElement('time'), what = document.createElement('small');
    n.textContent = e.name; when.textContent = day(e.date); when.title = new Date(e.date).toLocaleString(document.documentElement.lang);
    what.textContent = [e.folder, e.files !== undefined && t('pastCounts', e.pages, e.files, e.mb), e.fresh && `${t('fresh')}: ${e.fresh}`].filter(Boolean).join(' · ');
    if (e.partial || e.failed) { const s = document.createElement('span'); s.className = 'bad'; s.textContent = ` · ${e.partial ? t('unfinished') : `${t('failed')}: ${e.failed}`}`; what.append(s); }
    b.append(n, when, what); b.disabled = busy; b.title = busy ? '' : t('exportAgain');
    b.onclick = () => location.assign('app.html?' + new URLSearchParams({ root: e.root, course: e.id, name: e.name, list: JSON.stringify(e.root === root ? list : []) }));
    li.append(b); return li;
  }));
  $('history').showModal();
}
$('past').onclick = showPast;
$('forget').onclick = () => { localStorage.removeItem('history'); $('history').close(); };

// The list to choose several courses from
function showCourses() {
  const all = past();
  const boxes = list.map(([id, label]) => {
    const l = document.createElement('label'), i = document.createElement('input'), s = document.createElement('span');
    i.type = 'checkbox'; i.checked = chosen.has(id); i.onchange = () => { if (i.checked) chosen.add(id); else chosen.delete(id); refresh(); };
    s.textContent = label; l.append(i, s); $('list').append(l);
    const last = all.find(e => e.root === root && e.id === id && !e.partial);
    if (last) { const d = document.createElement('time'); d.textContent = '✓ ' + day(last.date); d.title = t('lastSaved'); l.append(d); }
    return i;
  });
  const refresh = () => {
    $('picked').textContent = t('picked', chosen.size, list.length);
    $('all').textContent = chosen.size === list.length ? t('selectNone') : t('selectAll');
    $('go').disabled = !chosen.size;
  };
  $('all').onclick = () => { const on = chosen.size < list.length; list.forEach(([id], n) => { boxes[n].checked = on; if (on) chosen.add(id); else chosen.delete(id); }); refresh(); };
  title(t('chooseCourses')); $('courses').hidden = false; $('more').hidden = true; refresh();
}
$('more').onclick = showCourses;

function finish(results, library) {
  const bad = results.filter(r => r.error || r.partial), one = results.length === 1 && results[0];
  if (one ? bad.length : bad.length === results.length || bad.some(r => r.partial)) state('fail'); else { ring(100); state('done'); }
  // Trying again starts with the courses that are missing
  if (bad.length) { q.set('pick', bad.map(r => r.id).join()); history.replaceState(null, '', '?' + q); }
  const at = (...parts) => parts.filter(Boolean).join(' / ');
  const where = r => r.error || (r.partial ? t('partial', at(one && place?.name, r.folder, 'index.html')) : at(one && place?.name, r.folder, 'index.html'));
  if (one) $('now').textContent = where(one); else { title(t('courses', results.length)); $('now').textContent = library ? at(place?.name, library) : ''; }
  for (const r of results) {
    const row = document.createElement('li');
    if (!one) { const s = document.createElement('span'); s.className = r.error || r.partial ? 'bad' : ''; s.textContent = r.error ? `${r.label}: ${r.error}` : where(r); row.append(s); }
    if (r.ex && r.fresh + r.failed + r.skipped + r.external) {
      const b = document.createElement('button'); b.className = 'report'; b.title = t('openReport');
      for (const [n, icon, label, cls] of [[r.fresh, 'i-new', t('fresh'), 'new'], [r.failed, 'i-alert', t('failed'), 'bad'], [r.skipped, 'i-skip', t('skipped'), ''], [r.external, 'i-link', t('external'), '']]) {
        if (!n) continue;
        const s = document.createElement('span'); s.className = cls;
        s.innerHTML = `<svg aria-hidden="true"><use href="#${icon}"/></svg>${n} ${label}`; b.append(s);
      }
      b.onclick = () => open(URL.createObjectURL(new Blob([r.ex.reportHtml(false)], { type: 'text/html' })));
      row.append(b);
    }
    if (row.childElementCount) $('results').append(row);
  }
  tell($('now').textContent || t('done'));
}

// Opens a dialog; true if the user agreed, false if they declined or pressed Escape
function ask(id) {
  const d = $(id); d.returnValue = ''; d.showModal();
  return new Promise(r => d.addEventListener('close', () => r(d.returnValue === 'ok'), { once: true }));
}
$('info').onclick = () => ask('about');
$('inter').onchange = async () => { if ($('inter').checked) { $('inter').checked = false; $('inter').checked = await ask('risk'); } };
// Remembered, except lessons and SCORM: those are agreed to each time
$('ext').checked = !!localStorage.ext; $('max').value = localStorage.max || '';
$('ext').onchange = () => { localStorage.ext = $('ext').checked ? 1 : ''; };
$('max').onchange = () => { localStorage.max = $('max').value; };
$('options').onsubmit = e => e.preventDefault();
$('go').onclick = () => {
  const s = document.body.dataset.state;
  if (s === 'idle' || s === 'folder') { if (localStorage.about) start(); else ask('about').then(ok => { if (ok) { localStorage.about = 1; start(); } }); }
  else if (s === 'run') { ex.stop(); wake(); }
  else if (s === 'offline') wake();
  else if (s === 'login') chrome.tabs.create({ url: ex.rules.courseUrl });
  else if (s === 'fail') location.reload();
  else if (s === 'none') openMoodle();
};
// While running, hovering turns the icon into Stop
$('go').onmouseenter = $('go').onfocus = () => { if (document.body.dataset.state === 'run') $('glyph').setAttribute('href', '#i-stop'); };
$('go').onmouseleave = $('go').onblur = () => { if (document.body.dataset.state === 'run') $('glyph').setAttribute('href', '#i-save'); };
// Continue by itself once the user is back from logging in, or the network returns
addEventListener('focus', () => wake());
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
addEventListener('online', () => wake());

// The folder is remembered, so that exporting again takes one click
const store = (mode, work) => new Promise((ok, no) => {
  const open = indexedDB.open('export', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('kept');
  open.onerror = () => no(open.error);
  open.onsuccess = () => { const r = work(open.result.transaction('kept', mode).objectStore('kept')); r.onsuccess = () => { ok(r.result); open.result.close(); }; r.onerror = () => no(r.error); };
});
function setPlace(dir) {
  place = dir || null; $('place').hidden = !place;
  if (place && document.body.dataset.state === 'folder') state('idle');
  if (place) $('place-name').textContent = $('place-name').title = place.name;
  if (document.body.dataset.state === 'idle') { const label = place ? t('export') : t('save'); $('go').setAttribute('aria-label', label); $('go-text').textContent = label; }
}
async function choosePlace() {
  const dir = await window.showDirectoryPicker({ id: 'moodle', mode: 'readwrite', startIn: 'documents' });
  const home = await homeFor(dir, chosen.size === 1 && `${root}/course/view.php?id=${[...chosen][0]}`);
  if (!home) { if (!place) state('folder'); $('hint').textContent = t('courseFolder', dir.name); return null; }
  $('hint').textContent = '';
  if (await home.getFileHandle('export-data.json').catch(() => null)) return home; // the copy of this course: only for this time
  await store('readwrite', s => s.put(home, 'folder')).catch(console.error);
  setPlace(home);
  return home;
}
// The folder of the last time, if it is still there and the user lets it be used; otherwise a new one
async function findPlace() {
  if (!place) return choosePlace();
  if (await place.requestPermission({ mode: 'readwrite' }) !== 'granted') return null;
  try { await place.keys().next(); return place; } catch { setPlace(null); throw new DOMException('', 'SecurityError'); } // moved or deleted: ask for another click
}
$('change').onclick = () => choosePlace().catch(refused);
// Closed without choosing. Perhaps the browser did not accept the folder, which it does not tell
function refused() { $('hint').textContent = place ? '' : t('newFolder'); }
const ready = store('readonly', s => s.get('folder')).then(setPlace).catch(() => {});

const EVERYWHERE = ['http://*/*', 'https://*/*'];
function origins() {
  if ($('ext').checked) return EVERYWHERE;
  const u = new URL(root); return [`${u.protocol}//${u.hostname}/*`];
}

async function start() {
  let dir;
  try {
    await ready;
    if (!await chrome.permissions.contains({ origins: origins() }) && !await chrome.permissions.request({ origins: origins() })) return;
    dir = await findPlace();
    if (!dir) return;
  } catch (e) {
    // The permission prompt was open too long, so the browser wants another click
    if (e.name === 'SecurityError') state('folder');
    else if (e.name === 'AbortError') refused();
    else { state('fail'); $('now').textContent = e.message; }
    return;
  }
  state('run');
  const jobs = list.filter(c => chosen.has(c[0])), results = [], total = { pages: 0, files: 0, bytes: 0, reused: 0 };
  const ui = {
    title: text => title(jobs.length > 1 ? `${results.length + 1}/${jobs.length} · ${text}` : text),
    log(m) { $('now').textContent = m; },
    item(kind, label) {
      if ($('tiles').childElementCount >= 800) return;
      const i = document.createElement('i'); i.className = kind; i.title = label; $('tiles').append(i);
    },
    stats(s) {
      $('n-pages').textContent = total.pages + s.pages; $('n-files').textContent = total.files + s.files; $('n-bytes').textContent = ((total.bytes + s.bytes) / 1048576).toFixed(1);
      $('n-kept').textContent = t('kept', total.reused + s.reused); $('kept').hidden = !(total.reused + s.reused);
      const n = s.pages + s.files; // the total is discovered along the way, so the ring only moves forward
      const part = n > 1 ? 90 * n / (n + s.left) * Math.min(1, n / 10) : 2;
      best = Math.max(best, (100 * results.length + part) / jobs.length); ring(best); tabTitle();
    },
    writing(part) { best = Math.max(best, (100 * results.length + 90 + 10 * part) / jobs.length); ring(best); tabTitle(); },
    // Ends when the user is back or clicks, and by itself now and then
    pause: why => new Promise(r => { if (document.body.dataset.state !== why) { state(why); if (why === 'login') tell(t('login')); } const timer = setTimeout(() => wake(), 15000); wake = () => { wake = () => {}; clearTimeout(timer); r(); }; }),
    resume: () => { if (document.body.dataset.state !== 'run') state('run'); },
  };
  const leave = e => e.preventDefault(); addEventListener('beforeunload', leave);
  // The browser may freeze or drop a tab left in the background, but not one that holds a lock
  let release; navigator.locks.request('export', { mode: 'shared' }, () => new Promise(r => { release = r; }));
  const me = await chrome.tabs.getCurrent(); await chrome.tabs.update(me.id, { autoDiscardable: false }).catch(() => {});
  let halted = false;
  for (const [id, label] of jobs) {
    if (halted) { results.push({ id, label, error: t('notReached') }); continue; }
    ui.title(label);
    ex = new Exporter({ root, course: id, dir, maxMB: +$('max').value || 0, interactive: $('inter').checked, linked: $('ext').checked, ui });
    try { const r = await ex.run(); halted = r.partial; results.push({ id, label, ex, ...r }); }
    catch (e) { console.error(e); halted = e instanceof StopError || e instanceof DiskError; results.push({ id, label, error: e.message }); }
    for (const k in total) total[k] += ex.count[k];
  }
  const kept = await writeLibrary(dir).catch(console.error);
  remember(results, kept?.courses || []); finish(results, kept?.page);
  removeEventListener('beforeunload', leave); release?.(); chrome.tabs.update(me.id, { autoDiscardable: true }).catch(() => {});
  // Access to every site is only for this export; access to Moodle stays, for the next course
  if (await chrome.permissions.contains({ origins: EVERYWHERE })) await chrome.permissions.remove({ origins: EVERYWHERE }).catch(console.error);
}

// Nothing is shown until the last folder is known, so that the page does not change under the user's eyes
await Promise.race([ready, new Promise(r => setTimeout(r, 1000))]);
if (!root || !list.length) findMoodle();
else {
  localStorage.root = root; state('idle'); setPlace(place);
  if (!course || chosen.size > 1) showCourses(); else { title(q.get('name') || list.find(c => c[0] === course)[1]); $('more').hidden = list.length < 2; }
}
