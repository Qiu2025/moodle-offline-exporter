// Injected into a Moodle page, so it must be self-contained: which course is open and which others the user has
export async function detect() {
  if (document.readyState === 'loading') await new Promise(r => { addEventListener('DOMContentLoaded', r); setTimeout(r, 5000); });
  const cfg = window.M && window.M.cfg;
  if (!cfg || !cfg.wwwroot || new URL(cfg.wwwroot).origin !== location.origin) return { error: 'not-moodle' };
  if (document.body.classList.contains('notloggedin')) return { error: 'not-logged-in' };
  const text = s => (new DOMParser().parseFromString(s || '', 'text/html').body.textContent).replace(/\s+/g, ' ').trim();
  let list = [];
  try { // the request behind Moodle's own "My courses" page; it only reads
    const method = 'core_course_get_enrolled_courses_by_timeline_classification';
    const r = await fetch(`${cfg.wwwroot}/lib/ajax/service.php?sesskey=${cfg.sesskey}&info=${method}`, {
      method: 'POST', signal: AbortSignal.timeout(6000), headers: { 'content-type': 'application/json' },
      body: JSON.stringify([{ index: 0, methodname: method, args: { classification: 'allincludinghidden', limit: 0, offset: 0, sort: 'fullname' } }]),
    });
    list = (await r.json())[0].data.courses.sort((a, b) => b.startdate - a.startdate).map(c => [String(c.id), text(c.fullname)]);
  } catch { /* not logged in, or an older Moodle: only the open course is offered */ }
  const m = document.body.className.match(/(?:^|\s)course-(\d+)(?:\s|$)/);
  if (!m || m[1] === '1') return list.length ? { root: cfg.wwwroot, list: JSON.stringify(list) } : { error: 'not-course' };
  const h1 = /\/course\/view\.php$/.test(location.pathname) && document.querySelector('.page-header-headings h1, #page-header h1, h1');
  const crumb = document.querySelector(`.breadcrumb a[href*="/course/view.php?id=${m[1]}"]`);
  const known = list.find(c => c[0] === m[1]);
  const name = (h1 && h1.textContent) || (known && known[1]) || (crumb && (crumb.title || crumb.textContent)) || '';
  return { root: cfg.wwwroot, course: m[1], name: name.replace(/\s+/g, ' ').trim(), list: JSON.stringify(list) };
}
