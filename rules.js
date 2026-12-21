// URL 规则：哪些链接属于这门课、可以安全地用 GET 打开。
// 用白名单而不是黑名单，这样绝不会误点「开始测验」「删除」「退出登录」。

// 每种活动的 view.php 除 id 之外允许保留的参数
const VIEW_PARAMS = {
  book: ['chapterid'], forum: ['f', 'p'], wiki: ['pageid'], data: ['d', 'page', 'rid'],
  glossary: ['page'], resource: ['redirect'],
};
// 只要打开就可能开始计时或产生一次尝试的活动
export const INTERACTIVE = new Set(['lesson', 'scorm']);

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

    if (path === '/pluginfile.php') { // 服务器未启用 slash arguments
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
    if (path === '/course/overview.php' || path === '/grade/report/user/index.php' || path === '/grade/report/index.php' ||
        /^\/mod\/\w+\/index\.php$/.test(path)) {
      return sp.get('id') === this.course ? page(['id']) : no;
    }
    if (path === '/mod/forum/discuss.php') return sp.get('d') ? page(['d']) : no;
    if (path === '/mod/quiz/review.php') return sp.get('attempt') ? page(['attempt', 'page', 'showall']) : no;
    const m = path.match(/^\/mod\/(\w+)\/view\.php$/);
    if (m) {
      const act = sp.get('action');
      if (act && act !== 'view') return no;                                       // 编辑提交、批改……
      if (m[1] === 'glossary' && sp.get('mode') && !(sp.get('mode') === 'letter' && /^(ALL)?$/.test(sp.get('hook') || ''))) return no;
      const r = page(['id', ...(VIEW_PARAMS[m[1]] || [])], { mod: m[1], cmid: sp.get('id') });
      return r.key.includes('?') ? r : no;
    }
    return no;
  }
}

// /pluginfile.php/CTX/COMPONENT/AREA/[ITEM/]dir/name  =>  各部分
export function parsePluginfile(key) {
  const u = new URL(key);
  const raw = u.searchParams.get('file') || u.pathname.split('/pluginfile.php')[1] || '';
  const s = raw.split('/').filter(Boolean).map(x => { try { return decodeURIComponent(x); } catch { return x; } });
  const [ctx, component, area, ...rest] = s;
  let item = null;
  if (rest.length > 1 && /^\d+$/.test(rest[0])) item = rest.shift();
  return { ctx, component, area, item, dirs: rest.slice(0, -1), name: rest.at(-1) || 'file' };
}

export function safeName(name, max = 80) {
  let s = String(name).normalize('NFC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, '')
    .replace(/[<>:"/\\|?*]/g, '-').replace(/~/g, '-').replace(/\s+/g, ' ').trim();
  const ext = (s.match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0];
  let base = ext ? s.slice(0, -ext.length) : s;
  base = [...base].slice(0, Math.max(8, max - ext.length)).join('').replace(/^\.+/, '').replace(/[. ]+$/, '');
  if (!base || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base)) base = '_' + base;
  return base + ext;
}

export const relPath = (from, to) => {
  const up = from.split('/').length - 1;
  return '../'.repeat(up) + to.split('/').map(encodeURIComponent).join('/');
};
