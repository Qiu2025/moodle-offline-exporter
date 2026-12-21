import { Exporter } from './crawler.js';

const $ = id => document.getElementById(id);
const q = new URLSearchParams(location.search);
const root = q.get('root'), course = q.get('course');
const show = (id, on = true) => { $(id).hidden = !on; };

if (!root || !course) {
  $('title').textContent = q.get('error') === 'not-course' ? '这里还不是课程页面' : '这个页面不是 Moodle';
  $('intro').textContent = '请先登录 Moodle，打开想导出的课程，再点一次工具栏上的图标。';
} else {
  $('intro').textContent = `${root}，课程编号 ${course}。会保存你能看到的页面和文件，不会提交或修改任何内容；Moodle 会像平时一样留下访问记录。`;
  show('setup');
  $('ext').onchange = refresh;
  $('grant').onclick = async () => { await chrome.permissions.request({ origins: origins() }); refresh(); };
  $('start').onclick = start;
  refresh();
}

function origins() { return $('ext').checked ? ['http://*/*', 'https://*/*'] : [new URL(root).protocol + '//' + new URL(root).hostname + '/*']; }
async function refresh() {
  const ok = await chrome.permissions.contains({ origins: origins() });
  show('grant', !ok); show('start', ok);
  $('grant').textContent = $('ext').checked ? '允许访问所有网站' : '允许访问 Moodle';
}

async function start() {
  let dir;
  try { dir = await window.showDirectoryPicker({ id: 'moodle', mode: 'readwrite', startIn: 'documents' }); }
  catch (e) { if (e.name !== 'AbortError') $('intro').textContent = '没能打开文件夹：' + e.message; return; }
  show('setup', false); show('work');
  const ex = new Exporter({
    root, course, dir, maxMB: +$('max').value || 0, interactive: $('inter').checked,
    ui: {
      title(t) { $('title').textContent = t; },
      log(m) { const li = document.createElement('li'); li.textContent = m; $('log').prepend(li); while ($('log').childElementCount > 200) $('log').lastChild.remove(); },
      stats(s) {
        $('phase').textContent = s.phase + (s.phase === '完成' ? '' : '……');
        $('n-pages').textContent = s.pages; $('n-files').textContent = s.files; $('n-left').textContent = s.left;
        $('n-bytes').textContent = (s.bytes / 1048576).toFixed(1) + ' MB';
      },
      needLogin: () => new Promise(r => { show('login'); wake = () => { show('login', false); r(); }; }),
    },
  });
  let wake = () => {};
  $('resume').onclick = () => wake();
  $('open-login').onclick = () => chrome.tabs.create({ url: ex.rules.courseUrl });
  $('stop').onclick = () => { ex.stop(); wake(); $('phase').textContent = '正在停止……'; };
  const leave = e => e.preventDefault(); addEventListener('beforeunload', leave);
  try {
    const r = await ex.run();
    $('result').textContent = `已保存到「${r.folder}」。双击里面的 index.html 就能浏览。` +
      (r.failed + r.skipped + r.external ? `有 ${r.failed} 项失败、${r.skipped} 项跳过、${r.external} 个外部链接，详见「导出报告.html」。` : '');
    document.body.dataset.done = 'ok';
  } catch (e) {
    console.error(e);
    $('phase').textContent = '没有完成';
    $('result').textContent = `${e.message}。再导出一次并选择同一个文件夹，已经下载的文件不会重新下载。`;
    document.body.dataset.done = 'error';
  }
  removeEventListener('beforeunload', leave); show('result'); show('stop', false); show('login', false);
}
