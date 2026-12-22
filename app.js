import { Exporter, StopError, DiskError, writeLibrary } from './crawler.js';
import { t, translatePage } from './i18n.js';

const $ = id => document.getElementById(id);
const q = new URLSearchParams(location.search);
const root = q.get('root'), course = q.get('course');
let list = []; // the user's courses: [id, name]
try { list = JSON.parse(q.get('list') || '[]'); } catch { /* a damaged address: only the open course is offered */ }
if (course && !list.some(c => c[0] === course)) list.unshift([course, q.get('name') || `Moodle ${course}`]);
const chosen = new Set((q.get('pick') || course || '').split(',').filter(id => list.some(c => c[0] === id)));
const LOOK = { // state -> [icon, name of the button]
  none: ['i-page', ''], idle: ['i-save', t('save')], run: ['i-save', t('stop')],
  folder: ['i-folder', t('chooseFolder')],
  login: ['i-login', t('login')], offline: ['i-wifi', t('offline')], done: ['i-done', t('done')], fail: ['i-retry', t('retry')],
};
let ex, wake = () => {}, best = 0, name = '';

function state(s) {
  document.body.dataset.state = s;
  const [icon, label] = LOOK[s];
  $('glyph').setAttribute('href', '#' + icon);
  $('go').setAttribute('aria-label', label); $('go').title = label; $('status').textContent = label;
  $('go').disabled = s === 'none' || s === 'done';
  if (s !== 'idle' && s !== 'folder') $('courses').hidden = true;
  $('options').hidden = s !== 'idle' && s !== 'folder';
  $('hint').hidden = $('options').hidden || !!localStorage.folder; // only until a folder has been chosen once
  $('progress').hidden = s === 'idle' || s === 'folder' || s === 'none';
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
if (localStorage.theme) document.documentElement.dataset.theme = localStorage.theme;
$('theme').onclick = () => {
  const dark = (localStorage.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  document.documentElement.dataset.theme = localStorage.theme = dark ? 'light' : 'dark';
};

if (root && list.length) { state('idle'); if (!course || chosen.size > 1) showCourses(); else { title(q.get('name') || list.find(c => c[0] === course)[1]); $('more').hidden = list.length < 2; } }
else { title(t('openCourse')); state('none'); }

// The list to choose several courses from
function showCourses() {
  const row = (label, on, change) => {
    const l = document.createElement('label'), i = document.createElement('input'), s = document.createElement('span');
    i.type = 'checkbox'; i.checked = on; i.onchange = () => { change(i.checked); refresh(); }; s.textContent = label; l.append(i, s); return l;
  };
  const refresh = () => {
    [...$('courses').querySelectorAll('input')].forEach((i, n) => { i.checked = n ? chosen.has(list[n - 1][0]) : chosen.size === list.length; });
    title(t('courses', chosen.size)); $('go').disabled = !chosen.size;
  };
  $('courses').replaceChildren(row(t('allCourses'), false, on => { chosen.clear(); if (on) list.forEach(c => chosen.add(c[0])); }),
    ...list.map(([id, label]) => row(label, false, on => { if (on) chosen.add(id); else chosen.delete(id); })));
  $('courses').hidden = false; $('more').hidden = true; refresh();
}
$('more').onclick = showCourses;

function finish(results, library) {
  const bad = results.filter(r => r.error || r.partial), one = results.length === 1 && results[0];
  if (one ? bad.length : bad.length === results.length || bad.some(r => r.partial)) state('fail'); else { ring(100); state('done'); }
  // Trying again starts with the courses that are missing
  if (bad.length) { q.set('pick', bad.map(r => r.id).join()); history.replaceState(null, '', '?' + q); }
  const where = r => r.error || (r.partial ? t('partial', `${r.folder} / index.html`) : `${r.folder} / index.html`);
  if (one) $('now').textContent = where(one); else { title(t('courses', results.length)); $('now').textContent = library || ''; }
  for (const r of results) {
    const row = document.createElement('li');
    if (!one) { const s = document.createElement('span'); s.className = r.error || r.partial ? 'bad' : ''; s.textContent = r.error ? `${r.label}: ${r.error}` : where(r); row.append(s); }
    if (r.ex && r.failed + r.skipped + r.external) {
      const b = document.createElement('button'); b.className = 'report'; b.title = t('openReport');
      for (const [n, icon, label, cls] of [[r.failed, 'i-alert', t('failed'), 'bad'], [r.skipped, 'i-skip', t('skipped'), ''], [r.external, 'i-link', t('external'), '']]) {
        if (!n) continue;
        const s = document.createElement('span'); s.className = cls;
        s.innerHTML = `<svg aria-hidden="true"><use href="#${icon}"/></svg>${n} ${label}`; b.append(s);
      }
      b.onclick = () => open(URL.createObjectURL(new Blob([r.ex.reportHtml(false)], { type: 'text/html' })));
      row.append(b);
    }
    if (row.childElementCount) $('results').append(row);
  }
}

// Opens a dialog; true if the user agreed, false if they declined or pressed Escape
function ask(id) {
  const d = $(id); d.returnValue = ''; d.showModal();
  return new Promise(r => d.addEventListener('close', () => r(d.returnValue === 'ok'), { once: true }));
}
$('info').onclick = () => ask('about');
$('inter').onchange = async () => { if ($('inter').checked) { $('inter').checked = false; $('inter').checked = await ask('risk'); } };
$('options').onsubmit = e => e.preventDefault();
$('go').onclick = () => {
  const s = document.body.dataset.state;
  if (s === 'idle' || s === 'folder') { if (localStorage.about) start(); else ask('about').then(ok => { if (ok) { localStorage.about = 1; start(); } }); }
  else if (s === 'run') { ex.stop(); wake(); }
  else if (s === 'offline') wake();
  else if (s === 'login') chrome.tabs.create({ url: ex.rules.courseUrl });
  else if (s === 'fail') location.reload();
};
// While running, hovering turns the icon into Stop
$('go').onmouseenter = $('go').onfocus = () => { if (document.body.dataset.state === 'run') $('glyph').setAttribute('href', '#i-stop'); };
$('go').onmouseleave = $('go').onblur = () => { if (document.body.dataset.state === 'run') $('glyph').setAttribute('href', '#i-save'); };
// Continue by itself once the user is back from logging in, or the network returns
addEventListener('focus', () => wake());
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
addEventListener('online', () => wake());

const EVERYWHERE = ['http://*/*', 'https://*/*'];
function origins() {
  if ($('ext').checked) return EVERYWHERE;
  const u = new URL(root); return [`${u.protocol}//${u.hostname}/*`];
}

async function start() {
  let dir;
  try {
    if (!await chrome.permissions.contains({ origins: origins() }) && !await chrome.permissions.request({ origins: origins() })) return;
    dir = await window.showDirectoryPicker({ id: 'moodle', mode: 'readwrite', startIn: 'documents' });
  } catch (e) {
    // The permission prompt was open too long, so the browser wants another click
    if (e.name === 'SecurityError') state('folder');
    else if (e.name !== 'AbortError') { state('fail'); $('now').textContent = e.message; }
    return;
  }
  localStorage.folder = 1;
  state('run');
  const jobs = list.filter(c => chosen.has(c[0])), results = [], total = { pages: 0, files: 0, bytes: 0 };
  const ui = {
    title: text => title(jobs.length > 1 ? `${results.length + 1}/${jobs.length} · ${text}` : text),
    log(m) { $('now').textContent = m; },
    item(kind, label) {
      if ($('tiles').childElementCount >= 800) return;
      const i = document.createElement('i'); i.className = kind; i.title = label; $('tiles').append(i);
    },
    stats(s) {
      $('n-pages').textContent = total.pages + s.pages; $('n-files').textContent = total.files + s.files; $('n-bytes').textContent = ((total.bytes + s.bytes) / 1048576).toFixed(1);
      const n = s.pages + s.files; // the total is discovered along the way, so the ring only moves forward
      const part = n > 1 ? 95 * n / (n + s.left) * Math.min(1, n / 10) : 2;
      best = Math.max(best, (100 * results.length + part) / jobs.length); ring(best); tabTitle();
    },
    // Ends when the user is back or clicks, and by itself now and then
    pause: why => new Promise(r => { if (document.body.dataset.state !== why) state(why); const timer = setTimeout(() => wake(), 15000); wake = () => { wake = () => {}; clearTimeout(timer); r(); }; }),
    resume: () => { if (document.body.dataset.state !== 'run') state('run'); },
  };
  const leave = e => e.preventDefault(); addEventListener('beforeunload', leave);
  let halted = false;
  for (const [id, label] of jobs) {
    if (halted) { results.push({ id, label, error: t('notReached') }); continue; }
    ui.title(label);
    ex = new Exporter({ root, course: id, dir, maxMB: +$('max').value || 0, interactive: $('inter').checked, linked: $('ext').checked, ui });
    try { const r = await ex.run(); halted = r.partial; results.push({ id, label, ex, ...r }); }
    catch (e) { console.error(e); halted = e instanceof StopError || e instanceof DiskError; results.push({ id, label, error: e.message }); }
    for (const k in total) total[k] += ex.count[k];
  }
  finish(results, await writeLibrary(dir).catch(console.error));
  removeEventListener('beforeunload', leave);
  // Access to every site is only for this export; access to Moodle stays, for the next course
  if (await chrome.permissions.contains({ origins: EVERYWHERE })) await chrome.permissions.remove({ origins: EVERYWHERE }).catch(console.error);
}
