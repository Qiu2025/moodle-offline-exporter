// Decides which links belong to the course and are safe to open.
// This is an allowlist rather than a blocklist, so that no link can start a quiz, delete a post or log the user out.

// Parameters of view.php to keep in addition to id, by activity type
const VIEW_PARAMS = {
  book: ['chapterid'], forum: ['f', 'p'], wiki: ['pageid'], data: ['d', 'page', 'rid'],
  glossary: ['page'], resource: ['redirect'],
};
// Activity types that are safe to open, since Moodle only records the visit
const SAFE = new Set(['assign', 'bigbluebuttonbn', 'book', 'chat', 'choice', 'data', 'feedback', 'folder', 'forum', 'glossary',
  'h5pactivity', 'imscp', 'label', 'page', 'quiz', 'resource', 'subsection', 'survey', 'url', 'wiki', 'workshop',
  // Common plugins, whose source was checked: without a form or sesskey, view.php only shows the page and records the visit
  'attendance', 'choicegroup', 'journal', 'lightboxgallery', 'questionnaire', 'scheduler']);

const INDEX_ONLY = /^(lti|lesson|scorm)$/; // must not be opened, but the pages that list them are safe

// Reasons that mean something is missing from the copy. Each is also the key of a message that explains it. The other
// reasons apply to links that open another site or change something in Moodle, so nothing is missing without them
export const REPORTED_REASONS = new Set(['mayStart', 'unknownType']);
// Why an activity must not be opened, or null if it may be
export function blockReason(mod, interactive) {
  if (SAFE.has(mod)) return null;
  if (/^(lti|zoom|googlemeet|teamsmeeting|webexactivity)$/.test(mod)) return 'sendsData';                                  // opening it sends the user's details to another service
  if (mod === 'lesson' || mod === 'scorm') return interactive ? null : 'mayStart'; // opening it may start a timer or an attempt
  return 'unknownType';                                                   // other plugins: the effects of a visit are unknown
}

// Decodes a URL component, or returns it unchanged if it is malformed
export const decode = s => { try { return decodeURIComponent(s); } catch { return s; } };

// The path of a URL with percent-encoded ASCII characters decoded, since the server treats both forms alike
const decodedPath = url => new URL(url).pathname.replace(/%[0-7][0-9a-f]/gi, decodeURIComponent);

const pick = (sp, names) => {
  const out = new URLSearchParams();
  for (const n of names) { const v = sp.get(n); if (v !== null && v !== '') out.set(n, v); }
  return out;
};

export class Rules {
  constructor(root, course) {
    this.root = root.replace(/\/$/, '');
    this.course = String(course);
    this.courseUrl = `${this.root}/course/view.php?id=${this.course}`;
  }

  // Images, styles and fonts may come from any site, but on Moodle only from scripts that serve files. Otherwise, a page
  // could use another script as an image source to have it requested with the user's session
  isAsset(url) {
    if (!url.startsWith(this.root + '/')) return true;
    const script = decodedPath(url).slice(new URL(this.root).pathname.replace(/\/$/, '').length).match(/^.*?\.php(?=\/|$)/i);
    return !script || /^\/(theme\/\w+|pluginfile|tokenpluginfile|user\/pix|filter\/\w+\/\w+|lib\/editor\/\w+\/loader|h5p\/\w+)\.php$/.test(script[0]);
  }

  // The same allowlist as URL filters, which the browser applies before sending a request. This covers activities that a
  // course page redirects to or embeds in a frame, which checking links would miss
  filters(interactive) {
    const at = path => `|${this.root}/mod/${path}`;
    return {
      block: [at('*.php'), at('*%2ephp')],
      allow: [...[...SAFE].flatMap(m => [at(m + '/view.php'), at(m + '/index.php')]), at('forum/discuss.php'), at('quiz/review.php'),
        ...['lti', 'lesson', 'scorm'].map(m => at(m + '/index.php')), ...(interactive ? [at('lesson/*.php'), at('scorm/*.php')] : [])],
    };
  }
  // The reason the filters block an address, or null if they do not
  filterReason(url, interactive) {
    const m = url.startsWith(this.root + '/mod/') && decodedPath(url).slice(new URL(this.root).pathname.replace(/\/$/, '').length).match(/^\/mod\/(\w+)\/([\w/]+)\.php/);
    if (!m) return null;
    if (m[2] === 'index' && (SAFE.has(m[1]) || INDEX_ONLY.test(m[1]))) return null;
    if (m[2] === 'view' || !SAFE.has(m[1])) return blockReason(m[1], interactive);
    return /^(forum\/discuss|quiz\/review)$/.test(`${m[1]}/${m[2]}`) ? null : 'mayChange';
  }

  // => { kind: 'page' | 'file' | 'internal' | 'external' | 'none', key, mod?, cmid? }
  classify(href) {
    let u;
    try { u = new URL(href); } catch { return { kind: 'none' }; }
    if (!/^https?:$/.test(u.protocol)) return { kind: 'none' };
    const bare = u.origin + u.pathname;
    if (!bare.startsWith(this.root + '/') && bare !== this.root) return { kind: 'external', key: u.href };
    const path = bare.slice(this.root.length);
    const sp = u.searchParams;
    const page = (names, extra = {}) => {
      const q = pick(sp, names).toString();
      return { kind: 'page', key: this.root + path + (q ? '?' + q : ''), ...extra };
    };
    const no = { kind: 'internal', key: u.href };

    if (path === '/pluginfile.php') { // the server does not support slash arguments
      const f = sp.get('file');
      return f ? { kind: 'file', key: `${bare}?file=${encodeURIComponent(f)}` } : no;
    }
    if (path.startsWith('/pluginfile.php/')) return { kind: 'file', key: bare };
    if (sp.has('sesskey')) return no;

    if (path === '/course/view.php') {
      if (sp.get('id') !== this.course) return no;
      if (sp.get('section') === '0') sp.delete('section');
      return page(['id', 'section']);
    }
    if (path === '/course/section.php') return sp.get('id') ? page(['id']) : no;
    const list = path.match(/^\/mod\/(\w+)\/index\.php$/)?.[1];
    if (path === '/course/overview.php' || path === '/grade/report/user/index.php' || path === '/grade/report/index.php' || SAFE.has(list) || INDEX_ONLY.test(list)) {
      return sp.get('id') === this.course ? page(['id']) : no;
    }
    if (path === '/mod/forum/discuss.php') return sp.get('d') ? page(['d']) : no;
    if (path === '/mod/quiz/review.php') return sp.get('attempt') ? page(['attempt', 'page', 'showall']) : no;
    const m = path.match(/^\/mod\/(\w+)\/view\.php$/);
    if (m) {
      const act = sp.get('action');
      if (act && act !== 'view') return no;                                       // edit a submission, grade, ...
      if (m[1] === 'glossary' && sp.get('mode') && !(sp.get('mode') === 'letter' && /^(ALL)?$/.test(sp.get('hook') || ''))) return no;
      const r = page(['id', ...(VIEW_PARAMS[m[1]] || [])], { mod: m[1], cmid: sp.get('id') });
      return r.key.includes('?') ? r : no;
    }
    return no;
  }
}

// The download address of a file on another site, or null if the link does not lead to a file
const FILE = /\.(pdf|docx?|pptx?|ppsx|xlsx?|od[tsp]|rtf|txt|csv|epub|zip|rar|7z|tgz|gz|mp3|m4a|wav|mp4|m4v|webm|mov)$/i;
export function externalDownloadUrl(href) {
  let u;
  try { u = new URL(href); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const drive = id => {
    const key = u.searchParams.get('resourcekey');
    return `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t${key ? '&resourcekey=' + encodeURIComponent(key) : ''}`;
  };
  let m;
  if (u.hostname === 'drive.google.com') {
    if ((m = u.pathname.match(/^\/file\/(?:u\/\d+\/)?d\/([\w-]+)/))) return drive(m[1]);
    const id = u.searchParams.get('id');
    return /^\/(open|uc)$/.test(u.pathname) && /^[\w-]+$/.test(id || '') ? drive(id) : null;
  }
  if (u.hostname === 'docs.google.com') {
    m = u.pathname.match(/^\/(document|spreadsheets|presentation)\/(?:u\/\d+\/)?d\/(?!e\/)([\w-]+)/);
    return m && `https://docs.google.com/${m[1]}/d/${m[2]}/export${m[1] === 'presentation' ? '/pdf' : '?format=' + (m[1] === 'spreadsheets' ? 'xlsx' : 'pdf')}`;
  }
  if (/\.sharepoint\.com$/.test(u.hostname) && /^\/:[a-z]:\//.test(u.pathname)) { if (u.pathname.startsWith('/:f:/')) return null; u.searchParams.set('download', '1'); return u.href; }
  if (/^(www\.)?dropbox\.com$/.test(u.hostname) && FILE.test(u.pathname)) { u.searchParams.set('dl', '1'); return u.href; }
  return FILE.test(u.pathname) ? u.href : null;
}
// The name in a Content-Disposition header, or ''
export function headerName(value) {
  const star = (value || '').match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (star) try { return decodeURIComponent(star[1].trim()); } catch { /* malformed encoding */ }
  return ((value || '').match(/filename\s*=\s*"([^"]*)"|filename\s*=\s*([^;]+)/i) || []).slice(1).find(Boolean)?.trim() || '';
}

// Whether an address contains a token or session key, such as a private feed. These must never be written to the copy
export const hasSecret = url => /\/(rss\/file|tokenpluginfile)\.php|[?&](authtoken|token|wstoken|key|sesskey)=|sesskey%3D/i.test(url);

// /pluginfile.php/CTX/COMPONENT/AREA/[ITEM/]dir/name  =>  its parts
export function parsePluginfile(key) {
  const u = new URL(key);
  const raw = u.searchParams.get('file') || u.pathname.split('/pluginfile.php')[1] || '';
  const s = raw.split('/').filter(Boolean).map(decode);
  const [ctx, component, area, ...rest] = s;
  let item = null;
  if (rest.length > 1 && /^\d+$/.test(rest[0])) item = rest.shift();
  return { ctx, component, area, item, dirs: rest.slice(0, -1), name: rest.at(-1) || 'file' };
}

export function safeName(name, max = 80) {
  let s = String(name).normalize('NFC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, '')
    .replace(/[<>:"/\\|?*]/g, '-').replace(/~/g, '-').replace(/\s+/g, ' ').trim();
  if (/\.(url|lnk|scf)$/i.test(s)) s += '.txt'; // browsers do not allow shortcuts and system files to be written
  const ext = (s.match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0];
  let base = ext ? s.slice(0, -ext.length) : s;
  base = [...base].slice(0, Math.max(8, max - ext.length)).join('').replace(/^\.+/, '').replace(/[. ]+$/, '');
  if (!base || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(base) || /^(desktop\.ini|thumbs\.db)$/i.test(base + ext)) base = '_' + base;
  return base + ext;
}

export const relPath = (from, to) => {
  const up = from.split('/').length - 1;
  return '../'.repeat(up) + to.split('/').map(encodeURIComponent).join('/');
};

// YouTube's embedded player does not work when opened directly, so link to the video page instead
export function youtubePageUrl(href) {
  let u; try { u = new URL(href); } catch { return href; }
  const id = /(^|\.)youtube(-nocookie)?\.com$/.test(u.hostname) && u.pathname.match(/^\/embed\/(?!videoseries)([\w-]{11})$/);
  return id ? `https://www.youtube.com/watch?v=${id[1]}` : href;
}
