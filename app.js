import { Exporter } from './crawler.js';
import { t, translatePage } from './i18n.js';

const $ = id => document.getElementById(id);
const q = new URLSearchParams(location.search);
const root = q.get('root'), course = q.get('course');
const LOOK = { // state -> [icon, name of the button]
  none: ['i-page', ''], idle: ['i-save', t('save')], run: ['i-save', t('stop')],
  login: ['i-login', t('login')], done: ['i-done', t('done')], fail: ['i-retry', t('retry')],
};
let ex, wake = () => {}, best = 0;

function state(s) {
  document.body.dataset.state = s;
  const [icon, label] = LOOK[s];
  $('glyph').setAttribute('href', '#' + icon);
  $('go').setAttribute('aria-label', label); $('go').title = label; $('status').textContent = label;
  $('go').disabled = s === 'none' || s === 'done';
  $('options').hidden = s !== 'idle';
  $('progress').hidden = s === 'idle' || s === 'none';
}
const ring = p => { $('bar').style.strokeDashoffset = 100 - p; };
const title = text => { $('title').textContent = document.title = text; };

translatePage();

$('report').hidden = true;
if (root && course) { title(q.get('name') || `Moodle ${course}`); state('idle'); }
else { title(t('openCourse')); state('none'); }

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
  if (s === 'idle') { if (localStorage.about) start(); else ask('about').then(ok => { if (ok) { localStorage.about = 1; start(); } }); }
  else if (s === 'run') { ex.stop(); wake(); }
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
    // SecurityError: the permission prompt was open too long, so the browser wants another click
    if (e.name !== 'AbortError' && e.name !== 'SecurityError') { state('fail'); $('now').textContent = e.message; }
    return;
  }
  state('run');
  ex = new Exporter({
    root, course, dir, maxMB: +$('max').value || 0, interactive: $('inter').checked,
    ui: {
      title,
      log(m) { $('now').textContent = m; },
      item(kind, name) {
        if ($('tiles').childElementCount >= 800) return;
        const i = document.createElement('i'); i.className = kind; i.title = name; $('tiles').append(i);
      },
      stats(s) {
        $('n-pages').textContent = s.pages; $('n-files').textContent = s.files; $('n-bytes').textContent = (s.bytes / 1048576).toFixed(1);
        const n = s.pages + s.files; // the total is discovered along the way, so the ring only moves forward
        best = Math.max(best, n > 1 ? 95 * n / (n + s.left) * Math.min(1, n / 10) : 2); ring(best);
      },
      needLogin: () => new Promise(r => { state('login'); wake = () => { wake = () => {}; state('run'); r(); }; }),
    },
  });
  const leave = e => e.preventDefault(); addEventListener('beforeunload', leave);
  try {
    const r = await ex.run();
    ring(100); state('done');
    $('now').textContent = `${r.folder} / index.html`;
    for (const [n, icon, name, cls] of [[r.failed, 'i-alert', t('failed'), 'bad'], [r.skipped, 'i-skip', t('skipped'), ''], [r.external, 'i-link', t('external'), '']]) {
      if (!n) continue;
      const s = document.createElement('span'); s.className = cls; s.title = name;
      s.innerHTML = `<svg aria-hidden="true"><use href="#${icon}"/></svg><span class="sr">${name}</span>${n}`; $('report').append(s);
    }
    $('report').hidden = !$('report').childElementCount;
    $('report').onclick = () => open(URL.createObjectURL(new Blob([ex.reportHtml(false)], { type: 'text/html' })));
  } catch (e) {
    console.error(e);
    state('fail'); $('now').textContent = e.message;
  }
  removeEventListener('beforeunload', leave);
  // Access to every site is only for this export; access to Moodle stays, for the next course
  if (await chrome.permissions.contains({ origins: EVERYWHERE })) await chrome.permissions.remove({ origins: EVERYWHERE }).catch(console.error);
}
