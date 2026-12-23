import { DiskError, StopError } from './export/common.js';
import { Exporter } from './export/exporter.js';
import { writeLibrary } from './export/library.js';
import { homeFor } from './export/state.js';
import { t, translatePage } from './i18n.js';
import { detect, moodlesIn, loggedIn } from './detect.js';
import { EVERYWHERE, giveBack } from './access.js';
import { store, openCopy } from './open.js';

const $ = id => document.getElementById(id);
const q = new URLSearchParams(location.search);
const root = q.get('root'), course = q.get('course');
// The user's courses: [id, name]. Kept for this tab, not in its address, which stays in the browser's history
const keep = (at, courses) => { sessionStorage.list = JSON.stringify({ root: at, courses }); };
if (q.get('from')) {
  const got = await chrome.runtime.sendMessage(q.get('from')).catch(() => null);
  if (got) keep(root, JSON.parse(got));
}
let list = [];
try { const kept = JSON.parse(sessionStorage.list); if (kept.root === root) list = kept.courses; } catch { /* only the open course is offered */ }
if (course) list = [list.find(c => c[0] === course) || [course, q.get('name') || `Moodle ${course}`], ...list.filter(c => c[0] !== course)]; // the open one comes first
const chosen = new Set((q.get('pick') || course || '').split(',').filter(id => list.some(c => c[0] === id)));
const LOOK = { // state -> [icon, name of the button]
  none: ['i-link', t('showCourses')], idle: ['i-save', ''], folder: ['i-folder', t('chooseFolder')], run: ['i-stop', t('stop')],
  login: ['i-login', t('login')], offline: ['i-retry', t('retry')], fail: ['i-retry', t('retry')],
  done: ['i-link', t('openCopy')],
};
let copyOf = null; // the course whose own copy was chosen as the folder, which is not remembered for others
let view = null; // opens what was saved, once there is something
let away = 0, openMoodle, ex, wake = () => {}, knocked = false, best = 0, name = '', place = null; // away: the tab opened to log in; knocked: worth trying again, but it was already being tried; place: the folder chosen the last time

function state(s) {
  document.body.dataset.state = s; delete document.body.dataset.end;
  const [icon = '', label = ''] = LOOK[s], start = s === 'idle' || s === 'folder', going = /^(run|login|offline)$/.test(s);
  $('glyph').setAttribute('href', '#' + icon); $('go-text').textContent = label; $('go').disabled = false; $('go').hidden = s === 'done' && !view; $('view').hidden = s !== 'fail' || !view;
  $('start').hidden = $('ask').hidden = s !== 'none'; $('from').hidden = $('way').hidden = $('to').hidden = $('left').hidden = s === 'none';
  $('change').hidden = $('courses').hidden = $('options').hidden = $('notes').hidden = !start; showPast(); $('flow').ariaHidden = !going;
  $('why').setAttribute('href', s === 'login' ? '#i-login' : '#i-wifi');
  $('hint').textContent = '';
  $('now').hidden = true; $('head').hidden = start; $('title').hidden = !start;
  if (going) headline({ login: t('expired'), offline: navigator.onLine ? t('noReply') : t('noConnection') }[s] || how()); $('results').hidden = start || s === 'none';
  $('status').textContent = s === 'login' || s === 'offline' ? $('head').textContent : '';
  tabTitle();
}
const headline = text => { $('head').textContent = text; };
const percent = () => (Math.floor(part) / 100).toLocaleString(document.documentElement.lang, { style: 'percent' });
const how = () => jobs.length > 1 ? t('nth', nth + 1, jobs.length) : t('savingOne');
const title = text => { name = text; if (document.body.dataset.state === 'none') $('ask').textContent = text; tabTitle(); };
// What there is to save, and where; the button asks for the folder first, so that each click leads to one question
function prepare() {
  if (!/^(idle|folder)$/.test(document.body.dataset.state)) return;
  state(place ? 'idle' : 'folder');
  const n = chosen.size, one = n === 1 && list.find(c => chosen.has(c[0]));
  title(one ? one[1] : n ? coursesOf(n) : t('yourCourses')); document.body.toggleAttribute('data-many', !one);
  $('place-name').textContent = $('place-name').title = placeName(); $('place-name').hidden = !place; $('change').title = place ? t('change') : t('chooseFolder'); $('change').ariaLabel = place ? `${t('change')}: ${placeName()}` : t('chooseFolder'); $('example').hidden = !!place;
  $('sum').textContent = '';
  if (place) { $('go-text').textContent = savesText(); $('go').disabled = !n; }
}
const placeName = () => place ? place.name || t('libraryTitle') : '';
const savesText = () => chosen.size < 2 ? t('saveCourse') : t('saveCourses', chosen.size);
// The tab shows how it is going, since the user is probably in another one
function tabTitle() {
  const s = document.body.dataset.state;
  if (s === 'run' && jobs.length > 1) { document.title = `${nth + 1}/${jobs.length} · ${jobs[nth][1]}`; return; }
  document.title = ({ run: `${Math.floor(part)}% · `, login: '⚠ ', offline: '⚠ ', fail: '⚠ ', done: '✓ ' }[s] || '') + name;
}

translatePage();

// Light or dark: as the system says, until the user chooses
$('theme').onclick = () => {
  const dark = (localStorage.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  document.documentElement.dataset.theme = localStorage.theme = dark ? 'light' : 'dark';
};

// Opened outside Moodle: go on by itself as soon as a tab shows one that the extension has access to. Otherwise ask for
// its address and look there in a tab of its own, which the user only gets to see if they have to log in
async function findMoodle() {
  let gone = false, called = false; // called: the user was sent to a tab from here, so bring them back
  let mine = null; // the tab opened from here: { id, host, root: its Moodle once known, sent: to log in, shown, timer }
  const tried = new Map(); // tab -> its address and when to look at it again
  const inspect = async tab => {
    const last = tried.get(tab.id);
    if (last && last.url === tab.url && last.until > Date.now()) return false;
    tried.set(tab.id, { url: tab.url, until: Date.now() + 8000 }); // a tab that is frozen or in between pages may never answer
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', injectImmediately: true, func: detect }).catch(() => []);
    return r?.result?.root ? r.result : false;
  };
  const go = async found => {
    if (gone) return true;
    gone = true;
    if (called) await comeBack(mine?.shown && mine.id, found.root);
    leave();
    const { list: courses, ...rest } = found; keep(rest.root, JSON.parse(courses));
    location.replace('app.html?' + new URLSearchParams(rest)); return true;
  };
  // Every tab on its own, so that one that does not answer does not hold up the rest. True once one shows Moodle:
  // the one used last, if it answers soon after the first
  const look = async () => {
    const known = (await chrome.permissions.getAll()).origins.filter(o => !/^(\*|https?):\/\/\*\//.test(o));
    const tabs = known.length ? await chrome.tabs.query({ url: known, discarded: false }) : [];
    const asked = tabs.sort((a, b) => b.lastAccessed - a.lastAccessed).map(inspect);
    const first = await Promise.any(asked.map(p => p.then(r => r || Promise.reject()))).catch(() => null);
    if (!first || gone) return gone;
    const late = new Promise(r => setTimeout(r, 500));
    for (const p of asked) { const r = await Promise.race([p, late]); if (r) return go(r); }
    return go(first);
  };

  // What the screen shows: start (the address), seek, several (Moodles to choose from), signin, or course (none is known yet)
  const step = s => {
    state('none'); document.body.dataset.step = s;
    title({ several: t('whichMoodle'), signin: t('logInFirst'), course: t('openACourse') }[s] || t('appName'));
    const typing = s === 'start' || s === 'seek', away = s === 'signin' || s === 'course';
    $('glyph').setAttribute('href', s === 'seek' ? '#i-wait' : '#i-link');
    $('go-text').textContent = s === 'seek' ? t('looking') : away ? t('goToMoodle') : t('showCourses'); $('go').removeAttribute('aria-label');
    $('go').hidden = s === 'several'; $('go').ariaDisabled = s === 'seek';
    $('connect').hidden = !typing; $('site').hidden = typing; $('sites').hidden = s !== 'several';
    $('site-name').textContent = mine?.host || '';
    $('hint').textContent = s === 'signin' && !mine.root ? t('orIcon') : '';
    if (s === 'signin' && !mine.root) { const i = new Image(); i.src = 'icons/48.png'; i.alt = ''; $('hint').prepend(i); }
    if (s !== 'start') wrong('');
    $('status').textContent = s === 'start' ? '' : s === 'seek' ? t('looking') : name;
  };
  const wrong = text => { $('wrong').textContent = text; $('wrong').hidden = !text; $('address').ariaInvalid = !!text; };
  // Forget the tab opened from here, and close it if the user never saw it
  const leave = () => { if (!mine) return; clearTimeout(mine.timer); if (!mine.shown) chrome.tabs.remove(mine.id).catch(() => {}); mine = null; };
  const startAgain = (text = '') => { leave(); step('start'); wrong(text); $('address').focus(); $('address').select(); };
  const show = () => { mine.shown = called = true; chrome.tabs.update(mine.id, { active: true }); };
  // The user is needed in the tab. It is brought to them once, and not if they are doing something else by now
  const need = s => { if (document.body.dataset.step !== s) { step(s); $('go').focus(); } if (!mine.shown && !document.hidden) show(); };
  const send = path => { const at = mine; chrome.tabs.update(at.id, { url: path }).catch(() => {}); settle(8000); };

  // Once the tab has come to rest: is it a Moodle, does it want a login, or does it only link to some?
  const settle = ms => { clearTimeout(mine.timer); mine.timer = setTimeout(judge, ms); };
  const judge = async () => {
    const at = mine, here = () => !gone && mine === at;
    const seen = chrome.scripting.executeScript({ target: { tabId: at.id }, world: 'MAIN', injectImmediately: true, func: detect, args: [true] })
      .then(([r]) => r.result, e => ({ error: /error/i.test(e.message) ? 'no-answer' : 'elsewhere' })); // elsewhere: on a site without access, such as one to log in
    const r = await Promise.race([seen, new Promise(r => setTimeout(r, 12000, { error: 'no-answer' }))]);
    if (!here() || !r) return; // on to another page, which is looked at in its turn
    if (r.root) return go(r);
    if (r.at && r.error !== 'not-moodle') at.root = r.at;
    if (r.error === 'not-course') return need('course');
    if (r.error === 'not-logged-in' && at.sent !== at.root) {
      at.sent = at.root;
      if (!/\/login\//.test((await chrome.tabs.get(at.id)).url)) return here() && send(at.root + '/login/index.php'); // its front page is for everyone
      if (!here()) return;
    }
    if (at.root || r.error === 'elsewhere') return need('signin');
    if (at.shown) return; // the user is on their way
    if (r.error === 'no-answer') return startAgain(t('noAnswer'));
    const sites = await moodlesIn([...r.links, [new URL('/moodle/', at.url).href, '']]);
    if (!here()) return;
    if (!sites.length) return startAgain(t('notMoodle'));
    const open = sites.length > 1 ? await Promise.all(sites.map(([root]) => loggedIn(root))) : [true];
    if (!here()) return;
    const enter = root => { at.root = root; step('seek'); $('go').focus(); send(root + '/my/'); };
    if (open.filter(Boolean).length === 1) return enter(sites[open.indexOf(true)][0]);
    step('several');
    $('sites').replaceChildren(...sites.map(([root, name]) => {
      const b = make('button', '', make('span', '', make('b', '', name), make('small', '', new URL(root).pathname)), glyph('i-more')); b.type = 'button'; b.onclick = () => enter(root);
      return make('li', '', b);
    }));
    $('sites').querySelector('button').focus();
  };
  chrome.tabs.onUpdated.addListener((id, change) => {
    if (!change.status && !change.url) return;
    tried.delete(id); look();
    if (id === mine?.id) settle(change.status === 'complete' ? 800 : 8000); // a page may send on to another, and some never finish loading
  });
  chrome.tabs.onRemoved.addListener(id => { if (id === mine?.id && !gone) { mine.shown = true; startAgain(); } });
  addEventListener('pagehide', leave);
  const soon = () => Promise.race([look(), new Promise(r => setTimeout(r, 2500))]);
  addEventListener('focus', look); setInterval(look, 1500); // a login goes through several pages, and some never finish loading
  // Opened from the icon on a Moodle after all: this page has nothing left to wait for
  new BroadcastChannel('moodle').onmessage = async () => { if (mine?.shown && !gone) { gone = true; chrome.tabs.remove((await chrome.tabs.getCurrent()).id); } };

  // Without access the browser does not tell which pages are open, so ask for it for this one address
  $('address').value = (q.get('at') || localStorage.root || '').replace(/^https:\/\//, '');
  $('address').oninput = () => { if (document.body.dataset.step === 'seek') { leave(); step('start'); } wrong(''); }; // another address after all
  $('site-change').onclick = () => startAgain();
  openMoodle = async () => {
    const now = document.body.dataset.step;
    if (now === 'seek') return;
    if (now !== 'start') return show();
    const typed = $('address').value.trim(); let u;
    try { u = new URL(/^https?:\/\//i.test(typed) ? typed : 'https://' + typed); } catch { /* shown below */ }
    if (!u || !/\.|^localhost$/.test(u.hostname)) return startAgain(t('badAddress'));
    if (!await chrome.permissions.request({ origins: [`${u.protocol}//${u.hostname}/*`] })) return startAgain(t('needAccess'));
    called = false; tried.clear(); step('seek'); if (await soon()) return;
    const me = await chrome.tabs.getCurrent(), root = localStorage.root, again = u.href.replace(/\/$/, '') === root;
    if (document.body.dataset.step !== 'seek') return;
    const tab = await chrome.tabs.create({ url: again ? root + '/my/' : u.href, active: false, index: me.index + 1, openerTabId: me.id });
    mine = { id: tab.id, host: u.host, url: u.href, root: again ? root : '' }; settle(8000);
  };
  $('connect').onsubmit = e => { e.preventDefault(); openMoodle(); };
  // Shown only if there is no Moodle to go on with, so that it does not flash by
  if (await soon()) return;
  step('start'); $('address').focus();
}

// Back to this page. The tab opened from it to log in is closed, unless it shows something else by now
async function comeBack(id, root) {
  const me = await chrome.tabs.getCurrent();
  await chrome.tabs.update(me.id, { active: true }); chrome.windows.update(me.windowId, { focused: true });
  const tab = id && await chrome.tabs.get(id).catch(() => null);
  if (tab?.url?.startsWith(root + '/')) await chrome.tabs.remove(id).catch(() => {});
}

// The user is probably somewhere else: tell them when they are needed, and when it is over
async function tell(text) {
  if (document.hasFocus() || Notification.permission !== 'granted') return;
  const n = new Notification(name, { body: text, icon: 'icons/128.png', tag: 'export' });
  n.onclick = () => { comeBack(); n.close(); };
}

// What was exported from this browser, the latest first. It stays here, and can be cleared
function past() { try { return JSON.parse(localStorage.history).filter(e => e?.date); } catch { return []; } }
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
// Only while no Moodle is known: after that, the list of courses says when each was saved
function showPast() {
  const all = past(), s = document.body.dataset.state;
  $('history').hidden = s !== 'none' || !all.length;
  const last = all.filter((e, i) => all.findIndex(o => o.root === e.root && o.id === e.id) === i); // of each course, only the last time
  $('entries').replaceChildren(...last.map(e => {
    const li = document.createElement('li'), b = document.createElement('button'), n = document.createElement('b'), when = document.createElement('time'), bad = e.partial ? t('unfinished') : e.failed ? `${t('failed')}: ${e.failed}` : '';
    n.textContent = e.name; when.textContent = day(e.date); when.title = new Date(e.date).toLocaleString(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' });
    const icon = glyph(bad ? 'i-alert' : 'i-done'); icon.classList.toggle('bad', !!bad);
    b.append(icon, n, bad && make('span', 'sr', bad), when); b.title = lines(bad, t('exportAgain'));
    b.onclick = () => location.assign('app.html?' + new URLSearchParams({ root: e.root, course: e.id, name: e.name }));
    li.append(b); return li;
  }));
  while ($('entries').nextElementSibling !== $('forget')) $('entries').nextElementSibling.remove();
  $('entries').after(...[fewer($('entries'))].filter(Boolean));
}
$('forget').onclick = () => { localStorage.removeItem('history'); $('history').open = false; showPast(); };

// A long list starts with its first rows, and the button for the rest is returned, to go under it
function fewer(ul) {
  const rest = [...ul.children].slice(8);
  if (rest.length < 3) return null;
  const b = make('button', 'text', t('showAll', ul.children.length)); b.type = 'button';
  rest.forEach(li => { li.hidden = true; });
  b.onclick = () => { rest.forEach(li => { li.hidden = false; }); rest[0].tabIndex = -1; rest[0].focus({ preventScroll: true }); b.remove(); };
  return b;
}

// The list to choose the courses from
function listCourses() {
  const all = past();
  const boxes = list.map(([id, label]) => {
    const l = make('label', 'pick'), i = document.createElement('input'), last = all.find(e => e.root === root && e.id === id && !e.partial);
    i.type = 'checkbox'; i.checked = chosen.has(id); i.onchange = () => { if (i.checked) chosen.add(id); else chosen.delete(id); refresh(); };
    l.append(i, make('span', '', label));
    if (last) { const d = make('time', '', '✓ ' + day(last.date)); d.title = t('lastSaved'); l.append(d); }
    $('list').append(l); return i;
  });
  const count = () => { $('picked').textContent = t('picked', chosen.size, list.length); $('all').textContent = chosen.size === list.length ? t('selectNone') : t('selectAll'); };
  const refresh = () => { count(); prepare(); ownPlace(); };
  $('all').onclick = () => { const on = chosen.size < list.length; list.forEach(([id], n) => { if (boxes[n].checked = on) chosen.add(id); else chosen.delete(id); }); refresh(); };
  $('count-all').hidden = list.length < 2; count();
}

// Shows what is being saved. item: it was just saved, and there may be many in a second
let shown = 0;
function say(text, item) {
  if (item && Date.now() - shown < 300) return; // too fast to read
  shown = Date.now(); $('now').textContent = text; steps.children[at].querySelector('small').textContent = text; // of the stage it belongs to
}
const mb = bytes => (bytes / 1048576).toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 });
const lines = (...all) => all.filter(Boolean).join('\n'); // one count on each line
const coursesOf = n => n === 1 ? t('oneCourse') : t('manyCourses', n);
const pagesOf = n => n === 1 ? t('onePage') : t('manyPages', n), filesOf = n => n === 1 ? t('oneFile') : t('manyFiles', n);
const newOf = n => n === 1 ? t('oneNew') : t('manyNew', n);
const missingOf = n => n === 1 ? t('oneMissing') : t('manyMissing', n), unfinishedOf = n => n === 1 ? t('oneUnfinished') : t('manyUnfinished', n);

function make(tag, cls, ...inside) { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...inside.filter(x => x)); return e; }
function glyph(id) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS(s.namespaceURI, 'use'); u.setAttribute('href', '#' + id); s.setAttribute('aria-hidden', 'true'); s.append(u); return s; }
// Every list at the end has the same two columns: what it is on the left, and one fact about it on the right. That is the
// reason for what is missing or not included, and the section for what is new or updated
const line = (icon, text, note, cls) => [glyph(icon), make('span', 'pair ' + (cls || ''), make('b', '', text), note && make('small', '', note))];

// What is new or not in the copy of a course, for the list at the end
function parts(r) {
  const { report } = r.ex;
  const label = (name, url) => { // a file that was never opened has only its address
    if (name && !/^https?:/.test(name)) return name;
    try { const u = new URL(url || name); return decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || u.hostname); } catch { return name || url; }
  };
  const part = (icon, text, cls, rows, open, last) => {
    if (!rows.length) return null;
    const seen = {}, list = make('ul', '', ...rows.map(([name, url, note, old]) => {
      const text = label(name, url), nth = seen[text + note] = (seen[text + note] || 0) + 1; // several videos of a page have its name
      const a = make(/^https?:/.test(url) ? 'a' : 'span', '', nth > 1 ? `${text} (${nth})` : text);
      if (a.localName === 'a') { a.href = url; a.title = url; a.target = '_blank'; a.rel = 'noreferrer'; }
      const mark = old && make('span', 'mark', glyph('i-retry'), make('span', 'sr', t('updated'))); if (mark) mark.title = t('updated');
      return make('li', 'pair', a, note && make('small', '', note), mark);
    }));
    const all = make('details', 'part', make('summary', cls, ...line(icon, text, String(rows.length)), glyph('i-more')), list, fewer(list), last);
    all.open = open; return all;
  };
  // Trying again does not bring what is gone or not for this user
  let again = null;
  if (!r.partial && report.failed.some(([, , why]) => why !== t('notThere') && why !== t('noAccess'))) {
    again = make('button', 'text', t('retry')); again.type = 'button';
    again.onclick = () => { chosen.clear(); chosen.add(r.id); start(); };
  }
  return [
    part('i-alert', t('failed'), 'bad', report.failed, true, again),
    ...report.lost.map(([file, why, effect]) => limit(effect, why, file)),
    part('i-new', t('fresh'), 'new', [...report.fresh].sort((a, b) => a[2] - b[2]).map(([name, path, old, section]) => [name, path, section, old]), !report.failed.length),
    r.since && !r.fresh && r.failed && make('div', 'row', ...line('i-new', t('nothingNew', day(r.since)))), // else the headline says it
    part('i-file', t('leftOut'), '', report.skipped),
  ].filter(Boolean);
}
// Something the copy cannot do because a file of its own was blocked. Nothing of the course is missing
const limit = (effect, why, file) => { const row = make('div', 'row limit', ...line('i-alert', effect, why)); row.title = file; return row; };

// How a course ended. Of only one, the headline already says what is wrong
function summary(r, one) {
  if (!r.ex) return line('i-alert', r.label, one ? '' : r.error, 'wrong');
  const wrong = r.partial ? t('notFinished') : r.failed ? missingOf(r.failed) : '';
  return line(wrong ? 'i-alert' : 'i-done', r.folder, wrong ? !one && wrong : filesOf(r.ex.count.files), wrong ? 'wrong' : 'good');
}

function finish(results, kept) {
  const bad = results.filter(r => r.error || r.partial), one = results.length === 1 && results[0];
  const sum = f => results.reduce((n, r) => n + (r.ex ? f(r) : 0), 0), missing = sum(r => r.failed);
  if (bad.length) { // trying again is for the courses that are missing
    chosen.clear(); bad.forEach(r => chosen.add(r.id));
    q.set('pick', [...chosen].join()); history.replaceState(null, '', '?' + q);
  } else { best = 100; meter(); }
  // Of several courses, the headline counts those that lack something: as many as are marked in the list
  const lacking = results.filter(r => r.error || r.partial || r.failed).length, count = one ? missing : lacking;
  // stopped: nothing was changed. bad: there is no complete copy. some: there is one, without as many as the headline says
  const [end, head] = one && one.error ? one.error === t('stopped') ? ['stopped', t('stopped')] : ['bad', t('notSaved')]
    : one && one.partial ? ['bad', t('notFinished')]
    : !one && lacking ? [bad.length < results.length ? 'some' : 'bad', unfinishedOf(lacking)]
    : missing ? ['some', missingOf(missing)]
    : one ? ['ok', one.since && !one.fresh ? t('nothingNew', day(one.since)) : t('courseSaved')]
    : ['ok', t('coursesSaved', results.length)];
  if (!one) title(coursesOf(results.length));
  view = (one ? one.ex : kept?.page) ? () => openCopy(place, one ? one.folder : '').catch(e => { $('hint').textContent = e.message; }) : null;
  state(bad.length ? 'fail' : 'done'); document.body.dataset.end = end; headline(head);
  $('view').textContent = one ? t('openCopy') : t('openAll'); if (!bad.length) $('go-text').textContent = $('view').textContent;
  if (bad.some(r => r.partial || r.error === t('stopped') || r.error === t('notReached'))) $('go-text').textContent = t('goOn');
  $('count').lastElementChild.textContent = count > 99 ? '99+' : count;
  say(one && end === 'bad' && one.error || ''); $('now').hidden = !$('now').textContent;

  counts(Object.fromEntries(['pages', 'files', 'bytes', 'reused'].map(k => [k, sum(r => r.ex.count[k])])));
  if (!one && !kept?.page && sum(() => 1)) $('hint').textContent = t('openEach'); // there is no list of courses to open
  if (one?.ex && place.name !== one.folder) $('place-name').title = `${placeName()} / ${one.folder}`;

  $('results').replaceChildren();
  if (kept?.lost) $('results').append(limit(t('lostList'), kept.lost, 'Moodle.html'));
  for (const r of results) {
    const more = r.ex ? parts(r) : [], row = summary(r, one), course = more.length ? make('details', 'course', make('summary', '', ...row, glyph('i-more')), ...more) : make('div', 'row', ...row);
    if (more.length && one) course.open = true;
    $('results').append(course);
  }
  tell(one && end === 'bad' && one.error ? `${head}: ${one.error}` : head); $('head').focus({ preventScroll: true });
}

// Remembered, except lessons and SCORM: those are agreed to each time
for (const old of ['ext', 'about']) localStorage.removeItem(old); // of earlier versions
$('ext').checked = localStorage.others !== 'no'; $('cap').checked = !!localStorage.max; $('max').value = localStorage.max || 100;
$('ext').onchange = () => { localStorage.others = $('ext').checked ? '' : 'no'; };
const limitMB = () => $('cap').checked && +$('max').value > 0 ? +$('max').value : 0;
$('cap').onchange = () => { if ($('cap').checked && !limitMB()) $('max').value = 100; localStorage.max = limitMB() || ''; };
$('max').oninput = () => { $('cap').checked = +$('max').value > 0; $('cap').onchange(); };
// A tick is not enough for what may cost the user a grade: it shows what can happen, and the button there is the yes
const ask = on => { $('risks').hidden = !on; $('inter').closest('label').hidden = on; };
$('inter').onchange = () => { if ($('inter').checked) { $('inter').checked = false; ask(true); $('risk-no').focus(); } };
$('risk-no').onclick = $('risk-yes').onclick = e => { $('inter').checked = e.target.id === 'risk-yes'; ask(false); $('inter').focus(); };
$('view').onclick = () => view();
$('go').onclick = () => {
  const s = document.body.dataset.state;
  if (s === 'folder') choosePlace().catch(refused);
  else if (s === 'idle') start();
  else if (s === 'run') { if (Date.now() - began > 600) ex.stop(); } // not with a double click on Save
  else if (s === 'offline') wake();
  else if (s === 'login') logIn();
  else if (s === 'fail') start();
  else if (s === 'done') view();
  else if (s === 'none') openMoodle();
};
async function logIn() {
  if (away && await chrome.tabs.update(away, { active: true }).catch(() => null)) return; // still open
  const me = await chrome.tabs.getCurrent();
  away = (await chrome.tabs.create({ url: ex.rules.courseUrl, index: me.index + 1, openerTabId: me.id })).id;
}
// Continue by itself once the user is back from logging in, or the network returns
addEventListener('focus', () => wake());
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
addEventListener('online', () => wake());
// As soon as a page of Moodle opens after the login, as some never finish loading
chrome.tabs.onUpdated.addListener((id, change, tab) => { if ((change.url || change.status === 'complete') && root && tab.url?.startsWith(root + '/') && !tab.url.startsWith(root + '/login/')) wake(); });

// The folder is remembered, so that exporting again takes one click
function setPlace(dir) {
  place = dir || null; prepare();
}
let picking = false;
async function choosePlace() {
  if (picking) return;
  picking = true; $('hint').textContent = '';
  const dir = await window.showDirectoryPicker({ id: 'moodle', mode: 'readwrite', startIn: 'documents' }).finally(() => { picking = false; });
  const home = await homeFor(dir, chosen.size === 1 && `${root}/course/view.php?id=${[...chosen][0]}`);
  if (!home) { $('hint').textContent = t('courseFolder', dir.name); return; }
  copyOf = await home.getFileHandle('export-data.json').then(() => [...chosen][0], () => null);
  if (!copyOf) await store('readwrite', s => s.put(home, 'folder')).catch(console.error);
  setPlace(home);
}
// The copy of a course is a place for that course only
async function ownPlace() { if (copyOf && (chosen.size > 1 || !chosen.has(copyOf))) { copyOf = null; setPlace(await store('readonly', s => s.get('folder'))); } }
// The chosen folder, if it is still there and the user lets it be used
async function openPlace() {
  if (await place.requestPermission({ mode: 'readwrite' }) !== 'granted') { $('hint').textContent = t('needFolder'); return null; }
  try { await place.keys().next(); return place; } catch { const gone = placeName(); state('idle'); setPlace(null); $('hint').textContent = t('folderGone', gone); return null; } // moved or deleted
}
$('change').onclick = () => choosePlace().catch(refused);
// Closed without choosing. Perhaps the browser did not accept the folder, which it does not tell
function refused(e) { if (e.name !== 'AbortError') console.error(e); $('hint').textContent = place ? '' : t('newFolder'); }
const ready = store('readonly', s => s.get('folder')).then(setPlace).catch(() => {});

function origins() {
  const u = new URL(root), own = `${u.protocol}//${u.hostname}/*`;
  return $('ext').checked ? [...EVERYWHERE, own] : [own]; // its own by name too, as that one stays when the rest is given back
}

async function access() {
  const allowed = async () => await chrome.permissions.contains({ origins: origins() }) || chrome.permissions.request({ origins: origins() });
  if (await allowed()) return true;
  if (!$('ext').checked) return false;
  $('ext').checked = false; localStorage.others = 'no'; // every site is too much for this user: the course alone, now and the next time
  return allowed();
}

// Each course is first downloaded and then made into pages that work offline: each stage goes from 0 to 100.
// jobs[nth] is the course, at its stage, and part how far that is. best: how far all of it got, for the bar at the end
let jobs = [], nth = 0, at = 0, part = 0;
const steps = $('steps'); // goes into the row of a course
function progress(p) {
  part = Math.max(part, p); best = Math.max(best, (100 * nth + (at ? 80 + part / 5 : part * .8)) / jobs.length);
  steps.children[at].style.setProperty('--p', part + '%'); meter(); tabTitle();
}
function meter() {
  $('flow').style.setProperty('--p', best + '%'); $('flow').ariaValueNow = Math.floor(part);
  if (document.body.dataset.state === 'run') headline(how());
  const row = $('results').querySelector('.live small'); if (row) row.textContent = percent();
}
// A row for each course, as at the end of several, and the stages are in that of the one being saved
function rows(results) {
  $('results').replaceChildren(...jobs.map(([, label], i) => i < results.length ? make('div', 'row', ...summary(results[i])) : make('div', i === nth ? 'live' : '', make('div', 'row', ...line('i-ring', label, i === nth && ' ')))));
  $('results').querySelector('.live').append(steps);
}
function phase(n) {
  at = n - 1; part = 0;
  [...steps.children].forEach((li, i) => { li.className = i < at ? 'past' : ''; li.ariaCurrent = i === at ? 'step' : null; li.style.setProperty('--p', i < at ? '100%' : '0%'); li.querySelector('small').textContent = ''; });
}
// Of all the courses: the pages read, and the files that are in the folder by now
function counts({ pages, files, bytes, reused }) {
  const news = files - reused; $('sum').title = pages ? pagesOf(pages) : '';
  $('sum').textContent = reused ? lines(filesOf(files), news && newOf(news)) : files ? lines(filesOf(files), mb(bytes) !== '0' && mb(bytes) + ' MB') : '';
}

// Held from the first click to the end, so that access is not taken back halfway. The browser may also freeze or
// drop a tab left in the background, but not one that holds a lock
let busy = false, began = 0;
async function start() {
  if (busy) return;
  busy = true; away = 0; $('hint').textContent = '';
  let release, lock;
  await new Promise(held => { lock = navigator.locks.request('export', { mode: 'shared' }, () => { held(); return new Promise(r => { release = r; }); }); });
  try { await run(); }
  finally { busy = false; release(); await lock; giveBack().catch(console.error); }
}
async function run() {
  let dir;
  try {
    await ready;
    if (!await access()) { $('hint').textContent = t('needAccess'); return; }
    localStorage.root = root; // of a site the user trusted
    dir = await openPlace();
    if (!dir) return;
  } catch (e) {
    // The first question was open too long, so the browser wants another click before the next
    if (e.name === 'SecurityError' || /gesture/.test(e.message)) $('hint').textContent = t('oneMore');
    else { state('fail'); document.body.dataset.end = 'bad'; headline(t('notSaved')); say(e.message); $('now').hidden = false; }
    return;
  }
  jobs = list.filter(c => chosen.has(c[0])); best = nth = part = 0; meter(); rows([]); say('');
  $('sum').textContent = $('sum').title = ''; document.body.toggleAttribute('data-many', jobs.length > 1);
  if (jobs.length > 1) title(coursesOf(jobs.length));
  state('run'); phase(1); began = Date.now(); if (document.activeElement === document.body) $('go').focus(); // the button that was used is gone
  const results = [], total = { pages: 0, files: 0, bytes: 0, reused: 0 };
  const ui = {
    title: text => { if (jobs.length < 2) { title(text); $('results').querySelector('b').textContent = text; } }, log: say,
    stats(s) {
      counts({ pages: total.pages + s.pages, files: total.files + s.files, bytes: total.bytes + s.bytes, reused: total.reused + s.reused });
      const n = s.pages + s.files; // the total is discovered along the way, so the bar only moves forward
      progress(n > 1 ? 100 * n / (n + s.left) * Math.min(1, n / 10) : 0);
    },
    preparing: done => { if (done === 0) { phase(2); say(''); } progress(100 * done); },
    // Ends when the user is back or clicks, and by itself now and then
    pause: why => new Promise(r => { if (document.body.dataset.state !== why) { state(why); if (why === 'login') tell(t('expired')); } const timer = setTimeout(() => wake(), 15000), again = knocked; knocked = false; wake = () => { wake = () => { knocked = true; }; clearTimeout(timer); r(); }; if (again) wake(); }),
    resume: () => { if (document.body.dataset.state !== 'run') state('run'); wake = () => {}; knocked = false; if (away) { comeBack(away, root); away = 0; } },
  };
  const leave = e => e.preventDefault(); addEventListener('beforeunload', leave);
  const me = await chrome.tabs.getCurrent(); await chrome.tabs.update(me.id, { autoDiscardable: false }).catch(() => {});
  let halted = false;
  for (const [id, label] of jobs) {
    if (halted) { results.push({ id, label, error: t('notReached') }); continue; }
    nth = results.length; ui.title(label); rows(results); phase(1); meter(); tabTitle();
    ex = new Exporter({ root, course: id, dir, maxMB: limitMB(), interactive: $('inter').checked, linked: $('ext').checked, ui });
    try { const r = await ex.run(); halted = r.partial; results.push({ id, label, ex, ...r }); }
    catch (e) { console.error(e); halted = e instanceof StopError || e instanceof DiskError; results.push({ id, label, error: e.message }); }
    for (const k in total) total[k] += ex.count[k];
  }
  const kept = await writeLibrary(dir).catch(console.error);
  remember(results, kept?.courses || []); finish(results, kept);
  removeEventListener('beforeunload', leave); chrome.tabs.update(me.id, { autoDiscardable: true }).catch(() => {});
}

// Nothing is shown until the last folder is known, so that the page does not change under the user's eyes
await Promise.race([ready, new Promise(r => setTimeout(r, 1000))]);
giveBack().catch(console.error); // of an export cut short
if (!root || !list.length) findMoodle();
else {
  new BroadcastChannel('moodle').postMessage('found');
  state('idle'); listCourses(); prepare();
}
