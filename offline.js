/* Interaction in the offline copy, in place of Moodle's own scripts: sections, drawers, menus, tabs, folder trees.
   The exporter writes window.moText, the messages in the user's language, above this. */
(function () {
  'use strict';
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function byRef(el) {
    var ref = el.getAttribute('data-bs-target') || el.getAttribute('data-target') || el.getAttribute('href') || '';
    if (ref.charAt(0) !== '#' || ref.length < 2) return null;
    return document.getElementById(decodeURIComponent(ref.slice(1)));
  }
  function toast(msg, href) {
    var t = document.getElementById('mo-toast');
    if (!t) {
      t = document.createElement('div'); t.id = 'mo-toast'; t.setAttribute('role', 'status');
      t.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#1d2125;color:#fff;padding:10px 16px;border-radius:8px;z-index:99999;font:14px/1.5 system-ui,sans-serif;max-width:90vw;box-shadow:0 4px 16px rgba(0,0,0,.3)';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    if (href) {
      var a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noreferrer';
      a.textContent = window.moText.online; a.style.cssText = 'color:#9cf;margin-left:12px'; t.appendChild(a);
    }
    t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 5000);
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
    var page = document.getElementById('page'), state = d.getAttribute('data-state');
    d.classList.toggle('show', open);
    if (open) { d.removeAttribute('aria-hidden'); d.removeAttribute('inert'); d.style.visibility = ''; }
    if (page && state) page.classList.toggle(state, open);
    if (d.classList.contains('drawer-left')) document.body.classList.toggle('drawer-open-index', open);
    if (d.classList.contains('drawer-right')) document.body.classList.toggle('drawer-open-block', open);
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target : e.target.parentElement;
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
      if (m) { var o = !m.classList.contains('show'); m.classList.toggle('show', o); m.parentNode.classList.toggle('show', o); b.setAttribute('aria-expanded', String(o)); }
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
    // Long texts folded in an assignment
    if ((b = el.closest('[class*="expand_"],[class*="contract_"]'))) {
      var id = b.className.match(/(expand|contract)_(\S+)/), full = id[1] === 'expand';
      $$('.full_' + id[2] + ',.contract_' + id[2]).forEach(function (x) { x.classList.toggle('hidefull', !full); x.style.display = full ? 'block' : 'none'; });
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
  document.addEventListener('submit', function (e) { e.preventDefault(); toast(window.moText.disabled); });
})();
