/* Makes the offline copy interactive without Moodle's own scripts: sections, drawers, menus, tabs, folder trees and search.
   The exporter prepends window.moText, which contains the interface messages. */
(function () {
  'use strict';
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  // This is the search index: send it to the page that embeds it, which must have known its unguessable name
  if (document.body.id === 'mo-texts') {
    if (window.parent !== window) window.parent.postMessage({ moSearch: $$('article').map(function (a) {
      var link = a.querySelector('a');
      return [link.textContent, link.getAttribute('href').replace('../', '').split('/').map(decodeURIComponent).join('/'), a.querySelector('small').textContent, $$('p', a).map(function (p) { return p.textContent; }).join('\f')];
    }) }, '*');
    return;
  }
  function byRef(el) {
    var ref = el.getAttribute('data-bs-target') || el.getAttribute('data-target') || el.getAttribute('href') || '';
    if (ref.charAt(0) !== '#' || ref.length < 2) return null;
    try { ref = decodeURIComponent(ref); } catch (e) { /* badly encoded */ }
    return document.getElementById(ref.slice(1));
  }
  var hiding; // timer that hides the toast
  function toast(msg, href) {
    var t = /** @type {HTMLElement} */ (document.getElementById('mo-toast'));
    if (!t) {
      t = document.createElement('div'); t.id = 'mo-toast'; t.setAttribute('role', 'status');
      t.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#1d2125;color:#fff;padding:10px 16px;border-radius:8px;z-index:99999;font:14px/1.5 system-ui,sans-serif;max-width:90vw;box-shadow:0 4px 16px rgba(0,0,0,.3)';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    if (href) {
      var a = document.createElement('a'); a.href = href; a.rel = 'noreferrer';
      a.textContent = window.moText.online; a.style.cssText = 'color:#9cf;margin-left:12px'; t.appendChild(a);
    }
    t.hidden = false; clearTimeout(hiding); hiding = setTimeout(function () { t.hidden = true; }, 5000);
  }
  function setCollapse(target, open) {
    target.classList.toggle('show', open);
    $$('[data-toggle="collapse"],[data-bs-toggle="collapse"]').forEach(function (b) {
      if (byRef(b) === target) { b.classList.toggle('collapsed', !open); b.setAttribute('aria-expanded', String(open)); }
    });
  }
  function closeMenus(except) {
    $$('.dropdown-menu.show').forEach(function (m) { if (m !== except) { m.classList.remove('show'); if (m.parentNode) m.parentNode.classList.remove('show'); } });
  }
  function drawer(btn) {
    var id = btn.getAttribute('data-target') || btn.getAttribute('data-bs-target');
    var d = id && document.getElementById(id.replace(/^#/, ''));
    if (!d) return;
    var open = btn.getAttribute('data-action') === 'closedrawer' ? false : !d.classList.contains('show');
    setDrawer(d, open);
    if (d.classList.contains('drawer-left') && wide) try { localStorage.setItem('mo-index', open ? 'open' : 'closed'); } catch (e) { /* storage is unavailable: applies to this page only */ }
  }
  function setDrawer(d, open) {
    var page = document.getElementById('page'), state = d.getAttribute('data-state');
    d.classList.toggle('show', open);
    if (open) { d.removeAttribute('aria-hidden'); d.removeAttribute('inert'); d.style.visibility = ''; }
    if (page && state) page.classList.toggle(state, open);
    if (d.classList.contains('drawer-left')) document.body.classList.toggle('drawer-open-index', open);
    if (d.classList.contains('drawer-right')) document.body.classList.toggle('drawer-open-block', open);
  }
  // On small screens the course index covers the page, so it starts closed. On larger ones, restore its last state
  var wide = window.innerWidth >= 992, saved = null;
  try { saved = localStorage.getItem('mo-index'); } catch (e) { /* storage is unavailable for file:// pages in some browsers */ }
  $$('.drawer.show').forEach(function (d) { if (wide && !(saved === 'closed' && d.classList.contains('drawer-left'))) return; d.style.transition = 'none'; setDrawer(d, false); requestAnimationFrame(function () { requestAnimationFrame(function () { d.style.transition = ''; }); }); });
  var here = document.querySelector('.courseindex .pageitem, #courseindex .pageitem'), pane = here && here.closest('.drawercontent');
  if (pane) pane.scrollTop += here.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 2;
  document.addEventListener('click', function (e) {
    var at = /** @type {Element} */ (e.target), el = at.closest ? at : at.parentElement;
    if (!el) return;
    var b;
    if ((b = el.closest('[data-toggler="drawers"]'))) { e.preventDefault(); drawer(b); return; }
    if ((b = el.closest('[data-toggle="toggleall"],[data-bs-toggle="toggleall"],#collapsesections,.collapseexpand'))) {
      e.preventDefault();
      var open = b.classList.contains('collapsed') || b.getAttribute('aria-expanded') === 'false';
      var scope = b.closest('form') || document.getElementById('region-main') || document;
      $$('[data-for="sectiontoggler"],.ftoggler [data-toggle="collapse"],.ftoggler [data-bs-toggle="collapse"]', scope).forEach(function (t) {
        var c = byRef(t); if (c) setCollapse(c, open);
      });
      b.classList.toggle('collapsed', !open); b.setAttribute('aria-expanded', String(open)); return;
    }
    if ((b = el.closest('[data-toggle="collapse"],[data-bs-toggle="collapse"]'))) {
      var c = byRef(b); if (c) { e.preventDefault(); setCollapse(c, !c.classList.contains('show')); return; }
    }
    if ((b = el.closest('[data-toggle="dropdown"],[data-bs-toggle="dropdown"]'))) {
      e.preventDefault();
      var m = b.parentNode.querySelector('.dropdown-menu');
      closeMenus(m);
      if (m) { var o = !m.classList.contains('show'); m.classList.toggle('show', o); m.parentElement.classList.toggle('show', o); b.setAttribute('aria-expanded', String(o)); }
      return;
    }
    if ((b = el.closest('[data-toggle="tab"],[data-bs-toggle="tab"],[data-toggle="pill"],[data-bs-toggle="pill"]'))) {
      var p = byRef(b);
      if (p) {
        e.preventDefault();
        $$('.nav-link.active,[role="tab"].active', b.closest('[role="tablist"],.nav')).forEach(function (x) { x.classList.remove('active'); });
        $$(':scope > .tab-pane', p.parentNode).forEach(function (x) { x.classList.remove('active', 'show'); });
        b.classList.add('active'); p.classList.add('active', 'show'); return;
      }
    }
    // Collapsed long text in an assignment
    if ((b = el.closest('[class*="expand_"],[class*="contract_"]'))) {
      var id = b.className.match(/(expand|contract)_(\S+)/), full = id[1] === 'expand';
      $$('.full_' + id[2] + ',.contract_' + id[2]).forEach(function (x) { x.classList.toggle('hidefull', !full); x.hidden = !full; x.style.display = full ? 'block' : 'none'; });
      $$('.summary_' + id[2] + ',.expand_' + id[2]).forEach(function (x) { x.style.display = full ? 'none' : ''; });
      e.preventDefault(); return;
    }
    // Folder tree (YUI treeview)
    if ((b = el.closest('.ygtvtp,.ygtvlp,.ygtvtm,.ygtvlm,.ygtvtph,.ygtvlph,.ygtvtmh,.ygtvlmh'))) {
      var kids = b.closest('.ygtvitem').querySelector(':scope > .ygtvchildren');
      if (kids) {
        var show = kids.style.display === 'none'; kids.style.display = show ? '' : 'none';
        b.className = b.className.replace(/ygtv([tl])[pm]h?/, function (_, x) { return 'ygtv' + x + (show ? 'm' : 'p'); });
      }
      e.preventDefault(); return;
    }
    closeMenus();
    var a = el.closest('a[data-mo-online]');
    if (a) { e.preventDefault(); toast(window.moText.missing, a.getAttribute('data-mo-online')); return; }
    a = el.closest('a[href="#"],button');
    if (a && !a.closest('video,audio')) { e.preventDefault(); if (a.closest('.ygtvitem')) return; toast(window.moText.disabled); }
  });
  // Search. This script's data-search attribute names the search index, which is loaded when the search box is first opened.
  // On the course list, window.moCourses contains [folder, title, search index] for each course, and all of them are searched
  var index = document.currentScript.getAttribute('data-search'), root = (index || '').replace(/assets\/.*$/, ''), courses = window.moCourses, lost = '', box, input, list;
  function load(file, then) { // then: receives the index, or null if it could not be loaded
    if (window.moShell) { window.moShell(file, then); return; } // inside the extension, copy.js reads the folder
    if (/\.js$/.test(file)) { // a course saved by an older version, whose index is a script
      window.moSearch = null;
      var s = document.createElement('script'); s.src = file; s.onload = s.onerror = function () { then(window.moSearch); }; document.head.appendChild(s); return;
    }
    var frame = document.createElement('iframe');
    function end(texts) { if (!frame) return; window.removeEventListener('message', got); frame.remove(); frame = null; then(texts); }
    function got(e) { if (e.source === frame.contentWindow && e.data && e.data.moSearch) end(e.data.moSearch); }
    window.addEventListener('message', got);
    frame.style.display = 'none'; frame.src = file;
    frame.onload = function () { setTimeout(end, 3000, null); }; // also fires if the file does not exist; an index sends its message before this
    document.body.appendChild(frame);
  }
  function loadAll(i, found) {
    if (i === courses.length) { window.moSearch = found; delete box.dataset.busy; find(); return; }
    load(encodeURIComponent(courses[i][0]) + '/' + courses[i][2], function (texts) {
      if (!texts) lost += (lost ? ', ' : window.moText.lost + ': ') + courses[i][1];
      loadAll(i + 1, found.concat((texts || []).map(function (e) { return [e[0], courses[i][0] + '/' + e[1], courses[i][1] + (e[2] ? ' / ' + e[2] : ''), e[3], courses[i][1]]; })));
    });
  }
  function svg(d) { return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; }
  var LENS = svg('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>');
  var PAGE = svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9.5h18"/>');
  var FILE = svg('<path d="M13.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5zM13.5 3v5.5H19"/>');
  // Removes case and accents one character at a time, so that positions still match the original text
  var letters = {};
  function plain(s) {
    return s.replace(/[^\x00-\x7f]/g, function (c) { return letters[c] || (letters[c] = c.normalize('NFD').charAt(0).toLowerCase().charAt(0) || c); }).toLowerCase();
  }
  function marked(el, text, words) { // appends the text with the words highlighted
    var low = plain(text), i = 0;
    while (i < text.length) {
      var at = -1, len = 0;
      words.forEach(function (w) { var k = low.indexOf(w, i); if (k >= 0 && (at < 0 || k < at || (k === at && w.length > len))) { at = k; len = w.length; } });
      if (at < 0) break;
      el.appendChild(document.createTextNode(text.slice(i, at)));
      var m = document.createElement('mark'); m.textContent = text.slice(at, at + len); el.appendChild(m); i = at + len;
    }
    el.appendChild(document.createTextNode(text.slice(i)));
  }
  function find() {
    var words = plain(input.value).split(/[\s,;"“”«»()]+/).filter(Boolean), whole = words.join(' '), hits = [], names = {};
    list.textContent = words.length ? '' : lost;
    if (!words.length || !window.moSearch || box.dataset.busy) return;
    window.moSearch.forEach(function (e) {
      e.low = e.low || [plain(e[0] + ' ' + e[2]), plain(e[3])];
      var score = 0;
      for (var i = 0; i < words.length; i++) {
        var inTitle = e.low[0].indexOf(words[i]) >= 0;
        if (!inTitle && e.low[1].indexOf(words[i]) < 0) return;
        score += inTitle ? 10 : 1;
      }
      if (plain(e[0]).indexOf(whole) >= 0) score += 100;
      names[e[0]] = (names[e[0]] || 0) + 1;
      hits.push([score, e]);
    });
    hits.sort(function (a, b) { return b[0] - a[0]; }).slice(0, 50).forEach(function (h) {
      var e = h[1], a = document.createElement('a'), isFile = e[1].split('/')[courses ? 1 : 0] === 'files';
      a.href = root + e[1].split('/').map(encodeURIComponent).join('/');
      a.innerHTML = (isFile ? FILE : PAGE) + '<span><b></b><small></small></span>';
      marked(a.querySelector('b'), e[0], words);
      // Find the document page that matches the most words, and the position of the first match
      var best = 0, at = -1, text = '', number = 0;
      e.low[1].split('\f').forEach(function (low, n) {
        var found = 0, first = -1;
        words.forEach(function (w) { var k = low.indexOf(w); if (k >= 0) { found++; if (first < 0 || k < first) first = k; } });
        if (found > best) { best = found; at = first; number = n; }
      });
      if (at >= 0) text = e[3].split('\f')[number];
      var small = a.querySelector('small'), from = Math.max(0, at - 40);
      function tag(text) { var i = document.createElement('i'); i.textContent = text; small.appendChild(i); }
      if (at >= 0 && names[e[0]] > 1 && e[2]) tag(e[2]); // tells apart results with the same name
      else if (e[4] && at >= 0) tag(e[4]);
      if (at >= 0 && e[3].indexOf('\f') >= 0) {
        tag(window.moText.page.replace('#', String(number + 1)));
        if (/\.pdf$/i.test(e[1])) a.setAttribute('href', a.getAttribute('href') + '#page=' + (number + 1));
      }
      marked(small, at < 0 ? e[2] : (from ? '…' : '') + text.slice(from, at + 120), words);
      list.appendChild(a);
    });
    if (!hits.length && window.moSearch.length) list.textContent = window.moText.nothing;
    if (lost) { var note = document.createElement('p'); note.textContent = lost; list.appendChild(note); }
  }
  function openSearch() {
    if (!box) {
      var st = document.createElement('style');
      st.textContent = '#mo-search{width:min(640px,92vw);max-height:76vh;margin:10vh auto auto;padding:0;border:0;border-radius:14px;background:#fff;color:#1d2125;box-shadow:0 12px 48px rgba(0,0,0,.35);overflow:hidden;font:15px/1.45 system-ui,sans-serif}' +
        '#mo-search[open]{display:flex;flex-direction:column}#mo-search::backdrop{background:rgba(0,0,0,.4)}' +
        '#mo-search label{display:flex;align-items:center;gap:12px;margin:0;padding:16px 20px;border-bottom:1px solid #e3e3e3}' +
        '#mo-search input{flex:1;min-width:0;border:0;outline:0;background:none;color:inherit;font:18px system-ui,sans-serif}' +
        '#mo-search div{overflow:auto;padding:8px;color:#6a737b}#mo-search div:empty{padding:0}' +
        '#mo-search a{display:flex;gap:12px;padding:10px 12px;border-radius:8px;color:#1d2125;text-decoration:none}#mo-search a:hover,#mo-search a:focus{background:#f0f2f4;outline:0}' +
        '#mo-search a svg{flex:none;margin-top:1px;color:#6a737b}#mo-search span{min-width:0;overflow-wrap:anywhere}#mo-search small{display:block;color:#6a737b;font-size:13px}#mo-search b{font-weight:600}.mo-dark #mo-search{background:#232120;color:#eee}.mo-dark #mo-search label{border-color:#3a3735}.mo-dark #mo-search a{color:#eee}.mo-dark #mo-search a:hover,.mo-dark #mo-search a:focus{background:#35322f}.mo-dark :is(#mo-search div,#mo-search small,#mo-search a svg){color:#aaa}.mo-dark #mo-search mark{background:#7a5a00}#mo-search i{margin-right:8px;font-style:normal;font-weight:600}#mo-search mark{padding:0;background:#ffe08a;color:inherit}';
      document.head.appendChild(st);
      box = document.createElement('dialog'); box.id = 'mo-search'; box.setAttribute('aria-label', window.moText.search);
      box.innerHTML = '<label>' + LENS + '<input type="search" autocomplete="off"></label><div role="region" aria-live="polite"></div>';
      input = box.querySelector('input'); list = box.querySelector('div');
      input.placeholder = window.moText.search; input.setAttribute('aria-label', window.moText.search);
      input.addEventListener('input', find);
      box.addEventListener('click', function (e) { if (e.target === box) box.close(); });
      box.addEventListener('keydown', function (e) { // the arrow keys move through the results
        var step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0, all = $$('a', list);
        if (e.key === 'Escape') { e.preventDefault(); box.close(); return; } // by default, Escape would only clear the search field
        if (e.key === 'Enter' && e.target === input && all[0]) { e.preventDefault(); all[0].click(); }
        if (!step || !all.length) return;
        e.preventDefault();
        (all[all.indexOf(document.activeElement) + step] || (step < 0 ? input : all[all.length - 1])).focus();
      });
      document.body.appendChild(box);
      if (courses) { box.dataset.busy = '1'; loadAll(0, []); } else load(index, function (texts) { window.moSearch = texts || []; if (!texts) lost = window.moText.lost; find(); });
    }
    if (courses) document.documentElement.classList.toggle('mo-dark', Number(window.getComputedStyle(document.body, null).backgroundColor.match(/\d+/)[0]) < 128);
    if (!box.open) box.showModal();
    input.select();
  }
  if (window === window.top || window.moShell) {
    var nav = document.getElementById('usernavigation'), lens = document.createElement('button'), swap = document.createElement('button'), bar = document.createElement('div');
    var page = document.createElement('style');
    page.textContent = '#mo-bar{display:flex;gap:4px;align-self:center;margin-left:auto}#mo-bar button{width:40px;height:40px;padding:0;border:0;border-radius:50%;background:none;color:inherit;cursor:pointer}#mo-bar button:hover{background:rgba(127,127,127,.2)}#mo-bar button:focus-visible{outline:2px solid currentColor}' +
      '#mo-bar.alone{position:fixed;top:12px;right:12px;z-index:9999;border-radius:20px;background:#fff;color:#1d2125;box-shadow:0 2px 8px rgba(0,0,0,.25)}#mo-bar.list{position:fixed;top:11px;right:52px}#mo-note{clear:both;margin:48px 0 0;font-size:13px;opacity:.7}#resourceobject{width:100%!important}' +
      '.mo-embed{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center;max-width:560px;margin:8px 0;padding:14px 18px;border:1px solid rgba(127,127,127,.35);border-radius:10px;overflow-wrap:anywhere}.mo-embed::before{content:"";width:0;border:solid transparent;border-width:7px 0 7px 12px;border-left-color:currentColor}.mo-embed small{opacity:.75}' +
      '@media print{#mo-bar{display:none}#page-header{display:block!important}html,body,#page-wrapper,#page{height:auto!important;min-height:0!important}}';
    document.head.appendChild(page);
    bar.id = 'mo-bar'; if (!nav) bar.className = 'alone';
    swap.type = 'button'; swap.id = 'mo-theme'; swap.title = window.moText.theme; swap.setAttribute('aria-label', window.moText.theme);
    swap.innerHTML = svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>');
    swap.addEventListener('click', function (e) { e.stopPropagation(); window.moTheme(); });
    lens.type = 'button'; lens.id = 'mo-lens'; lens.title = window.moText.search; lens.setAttribute('aria-label', window.moText.search); lens.innerHTML = LENS;
    bar.appendChild(lens); if (courses) bar.className = 'list'; else if (window.moTheme) bar.appendChild(swap); // the course list has its own theme switch
    (nav || document.body).appendChild(bar);
    var brand = nav && document.querySelector('.navbar .navbar-brand'); // match the text colour of the navigation bar
    if (brand) bar.style.color = window.getComputedStyle(brand).color;
    lens.addEventListener('click', function (e) { e.stopPropagation(); openSearch(); });
    document.addEventListener('keydown', function (e) {
      var typing = /^(input|textarea|select)$/i.test(/** @type {Element} */ (e.target).tagName);
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) { e.preventDefault(); openSearch(); }
    });
  }
  document.addEventListener('submit', function (e) { e.preventDefault(); toast(window.moText.disabled); });
})();
