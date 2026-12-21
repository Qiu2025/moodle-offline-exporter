import { Exporter } from './crawler.js';

const $ = id => document.getElementById(id);
const q = new URLSearchParams(location.search);
const root = q.get('root'), course = q.get('course');
const LOOK = { // 状态 -> [图标, 按钮的无障碍名称]
  none: ['i-page', ''], idle: ['i-save', '选择文件夹并导出'], run: ['i-save', '停止'],
  login: ['i-login', '登录 Moodle 后继续'], done: ['i-done', '完成'], fail: ['i-retry', '重试'],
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
const title = t => { $('title').textContent = document.title = t; };

$('report').hidden = true;
if (root && course) { title(q.get('name') || `Moodle ${course}`); state('idle'); }
else { title('先打开一门 Moodle 课程'); state('none'); }

$('options').onsubmit = e => e.preventDefault();
$('go').onclick = () => {
  const s = document.body.dataset.state;
  if (s === 'idle') start();
  else if (s === 'run') { ex.stop(); wake(); }
  else if (s === 'login') chrome.tabs.create({ url: ex.rules.courseUrl });
  else if (s === 'fail') location.reload();
};
// 运行时把鼠标移上去，图标变成「停止」
$('go').onmouseenter = $('go').onfocus = () => { if (document.body.dataset.state === 'run') $('glyph').setAttribute('href', '#i-stop'); };
$('go').onmouseleave = $('go').onblur = () => { if (document.body.dataset.state === 'run') $('glyph').setAttribute('href', '#i-save'); };
// 登录完回到这个标签页，或网络恢复，就自动继续
addEventListener('focus', () => wake());
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
addEventListener('online', () => wake());

function origins() {
  if ($('ext').checked) return ['http://*/*', 'https://*/*'];
  const u = new URL(root); return [`${u.protocol}//${u.hostname}/*`];
}

async function start() {
  let dir;
  try {
    if (!await chrome.permissions.contains({ origins: origins() }) && !await chrome.permissions.request({ origins: origins() })) return;
    dir = await window.showDirectoryPicker({ id: 'moodle', mode: 'readwrite', startIn: 'documents' });
  } catch (e) {
    // SecurityError：授权框停留太久，浏览器要求再点一次按钮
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
        const n = s.pages + s.files; // 总数是边走边发现的，所以圆环只进不退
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
    for (const [n, icon, name, cls] of [[r.failed, 'i-alert', '失败', 'bad'], [r.skipped, 'i-skip', '跳过', ''], [r.external, 'i-link', '外部链接', '']]) {
      if (!n) continue;
      const s = document.createElement('span'); s.className = cls; s.title = name;
      s.innerHTML = `<svg aria-hidden="true"><use href="#${icon}"/></svg><span class="sr">${name}</span>${n}`; $('report').append(s);
    }
    $('report').hidden = !$('report').childElementCount;
    $('report').onclick = () => open(URL.createObjectURL(new Blob([ex.reportHtml().replace(/<a href="index\.html">.*?<\/a> · /, '')], { type: 'text/html' })));
  } catch (e) {
    console.error(e);
    state('fail'); $('now').textContent = e.message;
  }
  removeEventListener('beforeunload', leave);
}
