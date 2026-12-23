// Runs in the sandbox where copy.js shows a page of the copy. Renders the page it receives and forwards clicks on links.
addEventListener('message', ({ source, data, ports: [port] }) => {
  if (source !== parent) return;
  const { html, files, key, kept, hash, y } = data, made = [], waiting = [];
  const url = n => {
    if (made[n] !== undefined || !files[n]) return made[n] || 'data:,'; // stylesheets can import each other
    made[n] = ''; return (made[n] = URL.createObjectURL(typeof files[n] === 'string' ? new Blob([fill(files[n])], { type: 'text/css' }) : files[n]));
  };
  const fill = text => text.replace(new RegExp(key + '(\\d+)_', 'g'), (_, n) => url(n));
  // Provide what offline.js and theme-copy.js expect, as when the copy is opened from its folder
  window.moText = data.text; window.moCourses = data.courses;
  Object.defineProperty(window, 'localStorage', { value: { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; port.postMessage({ keep: [k, v] }); } } });
  window.moShell = (texts, then) => port.postMessage({ texts, n: waiting.push(then) - 1 });
  port.onmessage = e => waiting[e.data[0]](e.data[1]);

  const box = () => { const p = document.getElementById('page'); return p?.scrollTop ? p : document.scrollingElement; };
  const jump = to => { const id = decodeURIComponent(to.slice(1)); (document.getElementById(id) || document.getElementsByName(id)[0] || document.documentElement).scrollIntoView(); };
  const follow = e => {
    const a = e.composedPath().find(n => n.localName === 'a' || n.localName === 'area'), href = a?.getAttribute('href') ?? a?.getAttribute('xlink:href');
    if (e.button > 1 || e.defaultPrevented || href == null) return;
    e.preventDefault();
    if (href.startsWith('#')) jump(href); else port.postMessage({ go: href, tab: !!e.button || e.ctrlKey || e.metaKey || e.shiftKey || !!a.getAttribute('target'), y: box().scrollTop });
  };
  document.open(); // also removes all existing listeners
  addEventListener('click', follow); addEventListener('auxclick', follow); addEventListener('submit', e => e.preventDefault());
  addEventListener('DOMContentLoaded', () => {
    port.postMessage({ ready: true });
    const p = document.getElementById('page'); if (y) { document.scrollingElement.scrollTop = y; if (p) p.scrollTop = y; } else if (hash) try { jump(hash); } catch { /* badly encoded */ }
  });
  document.write(fill(html)); document.close();
});
