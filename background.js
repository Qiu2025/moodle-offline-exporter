// 点击工具栏图标：识别当前标签页是哪门课程，然后打开导出页面。
function detect() {
  const m = document.body.className.match(/(?:^|\s)course-(\d+)(?:\s|$)/);
  const cfg = window.M && window.M.cfg;
  if (!cfg || !cfg.wwwroot) return { error: 'not-moodle' };
  if (!m || m[1] === '1') return { error: 'not-course' };
  return { root: cfg.wwwroot, course: m[1] };
}

chrome.action.onClicked.addListener(async (tab) => {
  let info = { error: 'not-moodle' };
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: detect });
    if (r && r.result) info = r.result;
  } catch { /* chrome:// 之类不能注入的页面 */ }
  chrome.tabs.create({ url: 'app.html?' + new URLSearchParams(info), index: tab.index + 1 });
});
