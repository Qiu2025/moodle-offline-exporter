// Removes everything from a saved page that only works online, so that no dead controls are left in the copy.

import { decode } from './rules.js';

// Site menus and panels, and controls for editing, posting and searching
const REMOVED = [
  '.primary-navigation', '#usernavigation > *', '.navbar-toggler', '#theme_boost-drawers-primary', '.usermenu', '.langmenu', '.editmode-switch-form',
  '.popover-region', '[data-region="right-hand-drawer"]', '[data-region="message-drawer"]', '#page-footer', 'body > footer', '#page-wrapper > footer', '.btn-footer-popover', '[data-region="footer-container-popover"]',
  '.singlebutton', '.singleselect', '.urlselect', '.jumpmenu', '.simplesearchform', '.path-mod-forum [id^="collapseAddForm"]', 'body:not([id^="page-mod-feedback"]) form.mform:has([type="submit"]):not(:has(.que))', '.tox-tinymce', '.inpage-reply',
  '[data-action="toggle-manual-completion"]', '[data-for="sectionBulkSelect"]', '[data-for="cmBulkSelect"]', '.bulkselect', '[data-action="toggleSelectionCm"]', '[data-action="toggleSelectionSection"]',
  '[data-region="sticky-footer"]', '.stickyfooter', '#courseindexdrawercontrols', '.section_add_menu', '.section-actions', '.action-menu', '.activity-actions', '.comment-area', '.comment-ctrl:not(:has(.comment-message))', '#cmt-tmpl', '.showcommentsnonjs', '.postratingform', '.glossaryexplain', '.entrybox',
  '[data-toggle="popover"]', '[data-bs-toggle="popover"]', '.helptooltip', '#tour-step-tool', '.resettour', '.editing_move', '.questionflag', '.initialbar', '.fp-navbar', '[data-type="favorite-toggle"]', '[data-type="subscription-toggle"]', '[data-container="discussion-tools"]',
].join();
// Blocks that are about the site or current activity rather than the course
const SITE_BLOCKS = 'calendar_month,calendar_upcoming,online_users,timeline,recentlyaccessedcourses,recentlyaccesseditems,starredcourses,myoverview,search_forums,globalsearch,navigation,settings,admin_bookmarks,private_files,login,news_items,recent_activity,activity_results,comments,course_list,tags,blog_menu,blog_recent,mentees,lp,accessreview'.split(',').map(b => '.block_' + b).join();
// Controls that offline.js supports
const kinds = ['collapse', 'toggleall', 'dropdown', 'tab', 'pill'];
const SUPPORTED_CONTROLS = [...kinds.flatMap(k => [`[data-toggle="${k}"]`, `[data-bs-toggle="${k}"]`]), '[data-toggler="drawers"]', '#collapsesections', '.collapseexpand', '[class*="expand_"]', '[class*="contract_"]', '.ygtvitem *'].join();
// Areas where a control is part of the teacher's content or the student's answer
const CONTENT_AREAS = '.que,.choices,.choicegroups,.mform,.no-overflow';

const textOf = el => el.textContent.replace(/\s+/g, '');
const withoutLabels = el => { const c = el.cloneNode(true); c.querySelectorAll('.sr-only,.visually-hidden,.accesshide,label').forEach(e => e.remove()); return c; };
const hasContent = el => textOf(el) || el.querySelector('img,video,audio,iframe,object,embed,svg,canvas,table');
// Whether an item that was not saved should link to the original: only activities, courses and files, not other site pages
function shouldLinkOnline(href) {
  try {
    const u = new URL(href);
    return /\/pluginfile\.php\//.test(u.pathname) || (/\/(mod\/[^/]+\/(view|discuss)|course\/(view|section))\.php$/.test(u.pathname) && [...u.searchParams.keys()].every(k => /^(id|d|section)$/.test(k)));
  } catch { return false; }
}

// home and self: relative links from this page to the course page and to itself
export function clean(doc, home, self) {
  const $ = s => [...doc.querySelectorAll(s)];
  const target = el => { const ref = el.getAttribute('data-bs-target') || el.getAttribute('data-target') || el.getAttribute('href') || ''; return !/^#./.test(ref) || doc.getElementById(decode(ref.slice(1))); };
  $(REMOVED).forEach(e => e.remove());
  $(SITE_BLOCKS).forEach(e => e.remove());
  $('.choicegroups-membersnames.hidden,.choicegroups-descriptions.hidden').forEach(e => e.classList.remove('hidden')); // the buttons that show them do not work offline
  $('.navbar-brand,.navbar a[data-mo-online]').forEach(e => { e.setAttribute('href', home); e.removeAttribute('data-mo-online'); });

  for (const el of $('button,input[type="submit"],input[type="button"],input[type="image"],input[type="reset"]')) if (!(el.matches(SUPPORTED_CONTROLS) && target(el)) && !el.closest('.no-overflow')) el.remove();
  for (const el of $('select,input[type="text"],input[type="search"],input[type="checkbox"],input[type="radio"],textarea')) {
    if (el.closest(CONTENT_AREAS)) { if (/^(checkbox|radio)$/.test(el.type)) el.setAttribute('disabled', ''); else el.setAttribute('readonly', ''); continue; }
    const box = el.closest('.custom-control,.form-check') || el;
    if (el.id) $(`label[for="${CSS.escape(el.id)}"]`).forEach(l => l.remove());
    box.remove();
  }
  for (const a of $('a[href^="#"],a[href=""]')) {
    const online = a.getAttribute('data-mo-online');
    if (online ? shouldLinkOnline(online) : (a.matches(SUPPORTED_CONTROLS) || a.getAttribute('href').length > 1) && target(a)) continue;
    if (a.matches('.btn,.nav-link,.dropdown-item,.list-group-item,.icon,[role="button"],[role="menuitem"]') || !hasContent(a)) { (a.closest('li.nav-item') || a).remove(); continue; }
    const span = doc.createElement('span'); span.append(...a.childNodes); // keep the text, such as a person's name
    span.className = a.className.replace(/\b(aalink|stretched-link|courseindex-link)\b/g, ''); a.replaceWith(span);
  }

  for (const a of $('thead a[href]')) if (a.getAttribute('href') === self) a.replaceWith(...a.childNodes); // table sorting links

  // Remove containers that are now empty
  for (const table of $('.discussion-list')) {
    const rows = [...table.rows], body = rows.filter(r => r.closest('tbody'));
    for (let i = rows[0]?.cells.length - 1; i >= 0; i--) if (body.length && body.every(r => r.cells[i] && !r.cells[i].querySelector('img') && !hasContent(withoutLabels(r.cells[i])))) rows.forEach(r => r.cells[i]?.remove());
  }
  for (const table of $('.submissionstatustable table')) if (!table.closest('.ygtvitem')) for (const row of [...table.rows]) if (row.cells.length > 1 && !hasContent([...row.cells].at(-1))) row.remove();
  for (const m of $('.dropdown-menu')) if (!m.querySelector('a[href],button') && !m.closest('.que')) { const box = m.closest('.dropdown,.btn-group,.dropdownmoremenu') || m; box.remove(); }
  for (const n of $('.secondary-navigation')) if (n.querySelectorAll('a[href]:not(.dropdown-toggle)').length < 2) n.remove();
  for (const e of $('.tertiary-navigation,.activity-header,.header-actions-container,#region-main-settings-menu,.navitem,.buttons')) if (!hasContent(e)) e.remove();
  for (const [col, box, cls] of [['.columnleft', '#page-content', 'blocks-pre'], ['.columnright', '#page-content', 'blocks-post'], ['[data-region="blocks-column"]', '#region-main', 'has-blocks']]) { // themes without drawers
    for (const e of $(col)) if (!e.querySelector('.block')) { e.remove(); $(box).forEach(b => b.classList.remove(cls)); }
  }
  for (const d of $('.drawer-right')) {
    if (d.querySelector('.block')) continue;
    d.remove(); $('.drawer-right-toggle').forEach(e => e.remove());
    doc.getElementById('page')?.classList.remove('show-drawer-right'); doc.body.classList.remove('drawer-open-block');
  }
}
