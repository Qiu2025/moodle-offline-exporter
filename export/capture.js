// These functions are injected into the Moodle page, so they must be self-contained.

// MAIN world, as soon as the page starts loading. Browsers throttle timers in background tabs to one run per second, and
// Moodle loads its scripts through long chains of timers. Timers in a worker are not throttled, so use those instead
export function unthrottleTimers() {
  // Browsers eventually freeze tabs in a collapsed group, unless they hold a lock
  navigator.locks?.request('moodle-offline-exporter', { mode: 'shared' }, () => new Promise(() => {})).catch(() => {});
  const { setTimeout: set, clearTimeout: clear } = window;
  let clock;
  try { clock = new Worker(URL.createObjectURL(new Blob(['onmessage = e => setTimeout(() => postMessage(e.data[0]), e.data[1])']))); } catch { return; }
  const due = new Map();
  clock.onmessage = e => { const run = due.get(e.data); if (run) { clear(e.data); run(); } };
  window.setTimeout = (f, ms, ...args) => {
    if (typeof f !== 'function' || ms > 1000) return set(f, ms, ...args);
    const run = () => { due.delete(id); f.apply(window, args); };
    const id = set(run, ms); // fallback in case the page does not allow workers
    due.set(id, run); clock.postMessage([id, ms || 0]);
    return id;
  };
  window.clearTimeout = window.clearInterval = id => { due.delete(id); clear(id); };
}

// MAIN world: waits until Moodle's own scripts (course index, players, formulas) have finished.
// => the session key, so that it can be removed from the copy
export async function waitUntilReady(whole) { // whole: false if the page never finished loading, for example because of an image, so that this does not wait for it
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const end = Date.now() + 15000;
  let calm = 0, size = -1;
  while (Date.now() < end && calm < 3) {
    // The exporter blocks requests that save preferences, so Moodle would list them as pending forever
    const p = ((window.M && window.M.util && window.M.util.pending_js) || []).filter(x => !/preferences?\b/i.test(x));
    // The course index loads asynchronously and is not always listed in pending_js
    const index = document.querySelector('#courseindex-content, #courseindex');
    const indexReady = !index || index.querySelector('.courseindex-section');
    const n = document.getElementsByTagName('*').length;
    calm = (document.readyState === 'complete' || !whole) && !p.length && indexReady && n === size ? calm + 1 : 0;
    size = n;
    await sleep(75);
  }
  // Moodle 5.1+: the Activities page loads each panel when it is expanded, so simulate that
  const unloaded = () => [...document.querySelectorAll('[data-region="loading-icon-container"][data-modname]:not([data-loaded])')];
  for (let i = 0; i < 2 && unloaded().length; i++) {
    for (const p of unloaded()) p.parentElement.dispatchEvent(new CustomEvent('core_collapsable_section_shown', { bubbles: true }));
    for (const until = Date.now() + 8000; unloaded().length && Date.now() < until;) await sleep(150);
  }
  // H5P renders inside its frame, which has no height until it finishes
  const drawn = f => {
    const d = f.contentDocument, inner = d && d.querySelector('iframe.h5p-iframe');
    return !!(inner ? inner.contentDocument : d)?.querySelector('.h5p-content > *');
  };
  try { for (const until = Date.now() + 8000; ![...document.querySelectorAll('iframe.h5p-player')].every(drawn) && Date.now() < until;) await sleep(150); } catch { /* from another site */ }
  // Assignment comments are loaded when expanded, which is a read-only request
  const lists = [...document.querySelectorAll('a.comment-link')].filter(a => +(a.textContent.match(/\((\d+)\)/) || [])[1] > 0).map(a => { a.click(); return a.parentElement.querySelector('.comment-ctrl'); }).filter(Boolean);
  if (lists.length) {
    for (const until = Date.now() + 8000; !lists.every(l => l.querySelector('.comment-message')) && Date.now() < until;) await sleep(150);
    await sleep(400); // wait for the expand animation
    lists.forEach(l => { l.style.cssText = 'display:block'; });
  }
  try {
    if (document.querySelector('.filter_mathjaxloader_equation')) { // MathJax never starts on a page without formulas
      const until = Date.now() + 8000;
      while (!(window.MathJax && (window.MathJax.Hub || window.MathJax.startup)) && Date.now() < until) await sleep(150);
      const mj = window.MathJax || {};
      const typeset = mj.Hub ? new Promise(r => mj.Hub.Queue(r)) : mj.startup && mj.startup.promise;
      await Promise.race([typeset, sleep(8000)]);
    }
  } catch { /* no formulas */ }
  return (window.M && window.M.cfg && window.M.cfg.sesskey) || '';
}

// ISOLATED world: serializes the current DOM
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
        case 'style': // rules added with insertRule() are not part of the text
          try { if (!a.textContent.trim() && a.sheet) b.textContent = [...a.sheet.cssRules].map(r => r.cssText).join('\n'); } catch {}
          break;
        case 'canvas':
          try { const im = doc.createElement('img'); im.src = a.toDataURL(); im.className = a.className; im.style.cssText = a.style.cssText; b.replaceWith(im); } catch {}
          break;
        case 'iframe':
          try { // same-origin embeds such as H5P become a static snapshot; uploaded pages and PDFs are saved as files
            const d = a.contentDocument;
            if (d && d.contentType === 'text/html' && d.body && d.body.childElementCount && !/\/pluginfile\.php/.test(a.src)) {
              b.setAttribute('srcdoc', serialize(d)); b.removeAttribute('src');
            }
          } catch {}
          break;
      }
    }
    // User tours and open dialogs are not course content
    clone.querySelectorAll('[data-flexitour="container"],[data-flexitour="backdrop"],[id^="tour-step-tool_usertours"],.modal-backdrop,.modal.show').forEach(e => e.remove());
    // Elements highlighted by a tour, such as the course index, are real content: keep them, but remove the tour attributes
    clone.querySelectorAll('[data-flexitour]').forEach(e => { e.removeAttribute('data-flexitour'); e.removeAttribute('aria-describedby'); });
    clone.setAttribute('data-mo-base', doc.baseURI);
    return '<!DOCTYPE html>\n' + clone.outerHTML;
  }
  // Set the height of H5P frames that do not have one yet, starting with the innermost
  const fit = doc => doc.querySelectorAll('iframe.h5p-player,iframe.h5p-iframe').forEach(f => {
    try { const d = f.contentDocument; fit(d); if (f.clientHeight < 40) f.style.height = `${Math.max(d.documentElement.scrollHeight, d.body.scrollHeight)}px`; } catch { /* from another site */ }
  });
  fit(document);
  // Report panels that never loaded, and replace their loading indicator
  const missing = [...document.querySelectorAll('[data-region="loading-icon-container"][data-modname]:not([data-loaded])')].map(p => { p.textContent = '—'; return p.dataset.modname; });
  const status = performance.getEntriesByType('navigation')[0]?.responseStatus || 0;
  return { missing, status, html: serialize(document), url: location.href, title: document.title, bodyClass: document.body.className, bodyId: document.body.id };
}
