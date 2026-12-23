// Detects the open course and the user's other courses. Injected into the page, so it must be self-contained.
// links: if the page is not a Moodle page, also return its links to the same host
export async function detect(links = false) {
  if (document.readyState === 'loading') await new Promise(r => { addEventListener('DOMContentLoaded', r); setTimeout(r, 5000); });
  const cfg = window.M && window.M.cfg;
  if (!cfg || !cfg.wwwroot || new URL(cfg.wwwroot).origin !== location.origin) {
    const near = links && [...document.links].filter(a => a.protocol === location.protocol && a.hostname === location.hostname).map(a => [a.href, a.textContent.replace(/\s+/g, ' ').trim()]);
    return { error: 'not-moodle', ...(/moodle/i.test(location.hostname) && { at: location.origin }), ...(near && { links: near }) };
  }
  if (document.body.classList.contains('notloggedin')) return { error: 'not-logged-in', at: cfg.wwwroot };
  const text = s => (new DOMParser().parseFromString(s || '', 'text/html').body.textContent).replace(/\s+/g, ' ').trim();
  let list = [];
  try { // the read-only request that Moodle's own "My courses" page makes
    const method = 'core_course_get_enrolled_courses_by_timeline_classification';
    const r = await fetch(`${cfg.wwwroot}/lib/ajax/service.php?sesskey=${cfg.sesskey}&info=${method}`, {
      method: 'POST', signal: AbortSignal.timeout(6000), headers: { 'content-type': 'application/json' },
      body: JSON.stringify([{ index: 0, methodname: method, args: { classification: 'allincludinghidden', limit: 0, offset: 0, sort: 'fullname' } }]),
    });
    list = (await r.json())[0].data.courses.sort((a, b) => b.startdate - a.startdate).map(c => [String(c.id), text(c.fullname)]);
  } catch { /* not logged in, or an older Moodle: only the open course is offered */ }
  const m = document.body.className.match(/(?:^|\s)course-(\d+)(?:\s|$)/);
  if (!m || m[1] === '1') {
    if (list.length) return { root: cfg.wwwroot, list: JSON.stringify(list) };
    return { error: document.querySelector('a[href*="/login/index.php"]') ? 'not-logged-in' : 'not-course', at: cfg.wwwroot }; // some sites log every visitor in as a guest
  }
  const h1 = /\/course\/view\.php$/.test(location.pathname) && document.querySelector('.page-header-headings h1, #page-header h1, h1');
  const crumb = document.querySelector(`.breadcrumb a[href*="/course/view.php?id=${m[1]}"]`);
  const known = list.find(c => c[0] === m[1]);
  const name = (h1 && h1.textContent) || (known && known[1]) || (crumb && (crumb.title || crumb.textContent)) || '';
  return { root: cfg.wwwroot, course: m[1], name: name.replace(/\s+/g, ' ').trim(), list: JSON.stringify(list) };
}

// Finds the Moodle sites that a page links to, such as the home page of a university with several of them.
// => [address, name] for each. Uses the same public endpoint as the Moodle app, without cookies, so the requests are anonymous
export async function findMoodleSites(links) {
  const names = new Map();
  for (const [href, name] of links) {
    const root = href.replace(/[?#].*/, '').replace(/\/(?:(?:login|my|course)\/.*|index\.php)?$/, '');
    if (!names.get(root)) names.set(root, name);
  }
  const who = 'tool_mobile_get_public_config', ask = new URLSearchParams({ info: who, args: JSON.stringify([{ index: 0, methodname: who, args: {} }]) });
  const found = await Promise.all([...names].slice(0, 30).map(async ([root, name]) => {
    try {
      const r = await fetch(`${root}/lib/ajax/service-nologin.php?${ask}`, { credentials: 'omit', signal: AbortSignal.timeout(6000) });
      const { wwwroot, sitename } = (await r.json())[0].data;
      return new URL(wwwroot).hostname === new URL(root).hostname && { root: wwwroot, name, sitename: new DOMParser().parseFromString(sitename, 'text/html').body.textContent.trim() };
    } catch { return null; }
  }));
  const all = [...new Map(found.filter(Boolean).map(m => [m.root, m])).values()];
  const clear = new Set(all.map(m => m.name).filter(Boolean)).size === all.length; // whether the link texts tell the sites apart, unlike "Log in" repeated for each
  return all.map(m => [m.root, clear ? m.name : m.sitename]);
}

export async function isLoggedIn(root) {
  try {
    const r = await fetch(root + '/my/', { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(6000) });
    return r.ok && r.url.startsWith(root + '/my/') && !/<body[^>]*\bnotloggedin\b/.test(await r.text());
  } catch { return false; } // redirected to a login page on another site
}
