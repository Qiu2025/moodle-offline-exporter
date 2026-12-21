// 这两个函数会被注入到 Moodle 页面里执行，必须自包含。

// MAIN world：等 Moodle 自己的 JS（课程目录、播放器、公式……）全部跑完
export async function waitReady() {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const end = Date.now() + 15000;
  let calm = 0, size = -1;
  while (Date.now() < end && calm < 2) {
    const p = window.M && window.M.util && window.M.util.pending_js;
    // 左侧课程目录是异步加载的，而且不一定登记在 pending_js 里
    const index = document.querySelector('#courseindex-content, #courseindex');
    const indexReady = !index || index.querySelector('.courseindex-section');
    const n = document.getElementsByTagName('*').length;
    calm = document.readyState === 'complete' && (!p || p.length === 0) && indexReady && n === size ? calm + 1 : 0;
    size = n;
    await sleep(150);
  }
  try {
    if (document.querySelector('.filter_mathjaxloader_equation')) { // 没有公式的页面 MathJax 根本不会启动
      const until = Date.now() + 8000;
      while (!(window.MathJax && (window.MathJax.Hub || window.MathJax.startup)) && Date.now() < until) await sleep(150);
      const mj = window.MathJax || {};
      const typeset = mj.Hub ? new Promise(r => mj.Hub.Queue(r)) : mj.startup && mj.startup.promise;
      await Promise.race([typeset, sleep(8000)]);
    }
  } catch { /* 没有公式 */ }
  return true;
}

// ISOLATED world：把当前 DOM 序列化
export function snapshot() {
  function serialize(doc) {
    const root = doc.documentElement;
    const clone = root.cloneNode(true);
    const live = root.querySelectorAll('*');
    const copy = clone.querySelectorAll('*');
    for (let i = 0; i < live.length; i++) {
      const a = live[i], b = copy[i];
      switch (a.localName) {
        case 'input':
          if (a.type === 'checkbox' || a.type === 'radio') b.toggleAttribute('checked', a.checked);
          else if (a.type !== 'password' && a.type !== 'file') b.setAttribute('value', a.value);
          break;
        case 'option': b.toggleAttribute('selected', a.selected); break;
        case 'textarea': b.textContent = a.value; break;
        case 'style': // 用 insertRule 加进去的规则不在文本里
          try { if (!a.textContent.trim() && a.sheet) b.textContent = [...a.sheet.cssRules].map(r => r.cssText).join('\n'); } catch {}
          break;
        case 'canvas':
          try { const im = doc.createElement('img'); im.src = a.toDataURL(); im.className = a.className; im.style.cssText = a.style.cssText; b.replaceWith(im); } catch {}
          break;
        case 'iframe':
          try { // 同源内嵌内容（例如 H5P）存成静态快照；上传的网页/PDF 按文件处理
            const d = a.contentDocument;
            if (d && d.contentType === 'text/html' && d.body && d.body.childElementCount && !/\/pluginfile\.php/.test(a.src)) {
              b.setAttribute('srcdoc', serialize(d)); b.removeAttribute('src');
            }
          } catch {}
          break;
      }
    }
    // 新手引导和正在弹出的对话框不属于课程内容
    clone.querySelectorAll('[data-flexitour="container"],[data-flexitour="backdrop"],[id^="tour-step-tool_usertours"],.modal-backdrop,.modal.show').forEach(e => e.remove());
    // 被引导高亮的是正常内容（例如课程目录），只去掉标记，不能删元素
    clone.querySelectorAll('[data-flexitour]').forEach(e => { e.removeAttribute('data-flexitour'); e.removeAttribute('aria-describedby'); });
    clone.setAttribute('data-mo-base', doc.baseURI);
    return '<!DOCTYPE html>\n' + clone.outerHTML;
  }
  return { html: serialize(document), url: location.href, title: document.title, bodyClass: document.body.className, bodyId: document.body.id };
}
