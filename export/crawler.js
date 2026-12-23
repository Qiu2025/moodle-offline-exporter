import { t } from '../i18n.js';
import { DiskError, SkipError, StopError, abs, isHtml, withoutHash } from './common.js';
import { httpErrorText } from './network.js';
import { popupUrl } from './rewrite.js';
import { REPORTED_REASONS, decode, externalDownloadUrl, safeName, youtubePageUrl, blockReason } from './rules.js';

const reasonText = why => REPORTED_REASONS.has(why) ? t(why) : '';

// The target of a resource or URL page that only links to it ("Click on … to open it") or embeds it. Null if the teacher
// added a description, in which case the page itself is saved
function wrappedTarget(doc, base) {
  for (const box of doc.querySelectorAll('#intro, #resourceintro, #urlintro, .activity-description')) {
    const said = box.cloneNode(true); said.querySelectorAll('.resourcedetails, .activity-information, [data-region="activity-information"], script, style').forEach(e => e.remove());
    if (said.textContent.trim() || said.querySelector('img, iframe, video, audio, object, svg')) return null;
  }
  const el = doc.querySelector('.resourceworkaround a[href], .urlworkaround a[href], .resourcecontent :is(object[data], iframe[src], embed[src], img[src], video[src], audio[src], source[src]), .mediaplugin :is(iframe[src], video[src], audio[src], source[src])');
  return el && abs(el.getAttribute('href') || el.getAttribute('data') || el.getAttribute('src'), base);
}

// Finds everything that belongs to the course, starting from its page, and sends each item to a tab or to the downloader
export class Crawler {
  /** @type {Map<string, Rec>} */
  recs = new Map();
  /** @type {Rec[]} */
  queue = [];
  /** @type {Rec[]} */
  retryQueue = []; // failed once: retried when everything else is done
  running = 0;
  // stop(): stops the export. progress(): something was completed. linked: save public files on other sites
  /** @param {Pick<ExportParts, 'rules' | 'stopper' | 'net' | 'disk' | 'tabs' | 'outline' | 'state' | 'downloader' | 'report' | 'count' | 'ui'> & { interactive: boolean; linked: boolean; stop: () => void; progress: () => void }} options */
  constructor({ rules, stopper, net, disk, tabs, outline, state, downloader, report, count, ui, interactive, linked, stop, progress }) {
    this.rules = rules; this.stopper = stopper; this.net = net; this.disk = disk; this.tabs = tabs; this.outline = outline; this.state = state; this.downloader = downloader;
    this.report = report; this.count = count; this.ui = ui; this.interactive = interactive; this.linked = linked; this.stop = stop; this.progress = progress;
  }

  get left() { return this.queue.length + this.running + this.retryQueue.length; }

  // ---------- Queue ----------
  /** @param {string} url @param {Partial<Rec>} ctx */
  add(url, ctx = {}) {
    const c = this.rules.classify(url);
    if (c.kind !== 'page' && c.kind !== 'file') return null;
    const reason = c.mod && blockReason(c.mod, this.interactive);
    if (reason) {
      if (!this.recs.has(c.key)) {
        this.recs.set(c.key, { key: c.key, status: 'skipped' });
        this.reportSkipped(this.outline.cms.get(c.cmid)?.name || c.key, c.key, reasonText(reason));
      }
      return c.key;
    }
    if (!this.recs.has(c.key)) {
      /** @type {Rec} */
      const rec = { key: c.key, kind: c.kind, mod: c.mod, cmid: c.cmid || ctx.cmid, section: ctx.section, pack: ctx.pack, status: 'queued' };
      this.recs.set(c.key, rec); this.queue.push(rec);
    }
    return c.key;
  }
  // Queues a file on another site, if the user chose to save them or an earlier export did. => whether it was accepted
  /** @param {string} url @param {Partial<Rec>} context */
  addExternal(url, { label, where, ...ctx }) {
    if (this.rules.classify(url).kind !== 'external') return false;
    const key = withoutHash(url), source = externalDownloadUrl(key);
    if (!source || !(this.linked || this.state.previousFiles[key])) return false;
    if (!this.recs.has(key)) {
      /** @type {Rec} */
      const rec = { ...ctx, key, kind: 'file', source, label, where: label || where, status: 'queued' };
      this.recs.set(key, rec); this.queue.push(rec);
    }
    return true;
  }
  // Processes the queue until nothing is left
  async processQueue() {
    const lanes = [];
    const lane = async (kind, tab) => {
      for (;;) {
        this.stopper.check();
        const i = this.queue.findIndex(r => r.kind === kind);
        if (i < 0) {
          if (!this.queue.length && !this.running) {
            if (!this.retryQueue.length) return;
            this.queue.push(...this.retryQueue.splice(0)); this.wake(); continue;
          }
          await new Promise(r => { (this.idle ??= []).push(r); });
          continue;
        }
        const [rec] = this.queue.splice(i, 1);
        this.running++;
        try { await (kind === 'page' ? this.doPage(rec, tab) : this.downloader.download(rec)); rec.status = rec.status === 'queued' ? 'done' : rec.status; }
        catch (e) {
          if (e instanceof StopError || e instanceof DiskError) { this.queue.push(rec); throw e; }
          if (e instanceof SkipError) { rec.status = 'skipped'; this.reportSkipped(rec.title || this.outline.cms.get(rec.cmid)?.name || rec.key, rec.key, e.reason); }
          else if (!rec.again && !e.fatal) { rec.again = true; this.retryQueue.push(rec); }
          else { rec.status = 'failed'; this.report.failed.push([this.displayName(rec), rec.key, e.message]); this.ui.log(`${t('failed')}: ${this.displayName(rec)}`); }
        } finally {
          this.running--; this.progress(); this.wake();
        }
      }
    };
    for (const t of this.tabs.ids) lanes.push(lane('page', t));
    for (let i = 0; i < 4; i++) lanes.push(lane('file'));
    try { await Promise.all(lanes); } catch (e) { this.stop(); await Promise.allSettled(lanes); throw e; }
  }
  wake() { const w = this.idle || []; this.idle = null; w.forEach(f => f()); }
  // Returns the record for the page or file that rec redirected to, or null if another record already covers it
  /** @param {Rec} rec @param {string} key @param {'page' | 'file'} kind @returns {Rec | null} */
  recordRedirect(rec, key, kind) {
    rec.alias = key;
    const known = this.recs.get(key);
    if (known) return known.from === rec ? known : null; // created by an earlier, failed attempt of the same record
    /** @type {Rec} */
    const f = { ...rec, key, kind, alias: undefined, from: rec, status: 'done' };
    this.recs.set(key, f); return f;
  }
  // Reports an item that was not opened. why is empty for plain links, which are not reported because they still lead to the original
  reportSkipped(name, url, why) { if (why) this.report.skipped.push([name, url, why]); }

  // ---------- Pages ----------
  /** @param {Rec} rec @param {number} tab */
  async doPage(rec, tab) {
    let url = rec.key;
    if (rec.mod === 'url') { // forceview prevents a URL activity from redirecting, so that its real address can be read
      const r = await this.net.get(rec.key + '&forceview=1');
      const d = await this.net.html(r);
      const only = wrappedTarget(d, r.url), a = d.querySelector('.urlworkaround a[href]');
      const to = only || a && abs(a.getAttribute('href'), r.url);
      if (/^https?:/.test(to)) {
        const ctx = { cmid: rec.cmid, section: rec.section };
        if (!this.add(to, ctx)) this.addExternal(to, { ...ctx, label: this.outline.cms.get(rec.cmid)?.name });
        if (only) { rec.external = youtubePageUrl(to); return; }
      }
      url = r.url;
    }
    if (rec.mod === 'resource' || rec.mod === 'url') { // these may turn out to be files, so request them first; other pages are only opened in a tab
      const r = await this.net.get(url);
      if (!isHtml(r.headers.get('content-type')) || this.rules.classify(r.url).kind === 'file') {
        const c = this.rules.classify(r.url); // mod/resource redirected to its file
        const f = c.kind === 'file' ? this.recordRedirect(rec, c.key, 'file') : rec;
        if (!f) { r.body?.cancel(); return; }
        f.main = f !== rec;
        try { return await this.downloader.save(f, r); }
        catch (e) { if (e instanceof StopError || e instanceof SkipError || e instanceof DiskError || e.fatal) throw e; await this.net.ensureSession(); return this.downloader.download(f); }
      }
      const to = wrappedTarget(await this.net.html(r), r.url);
      const c = to && rec.mod === 'resource' && this.rules.classify(to);
      if (c?.kind === 'file') { const f = this.recordRedirect(rec, c.key, 'file'); if (f) { f.main = true; await this.downloader.download(f); } return; }
    }
    const snap = await this.load(tab, url);
    const fin = this.rules.classify(snap.url);
    if (fin.kind !== 'page') throw new SkipError('');
    const reason = fin.mod && blockReason(fin.mod, this.interactive);
    if (reason) throw new SkipError(reasonText(reason));
    if (fin.key !== rec.key && rec.key === this.rules.courseUrl) { // a course with a single activity opens it directly
      this.recs.set(fin.key, { key: fin.key, alias: rec.key, status: 'done' });
    } else if (fin.key !== rec.key) { // redirected to another page: treat both as one
      rec = this.recordRedirect(rec, fin.key, 'page');
      if (!rec) return;
    }
    if (!new RegExp(`(^|\\s)course-${this.rules.course}(\\s|$)`).test(snap.bodyClass)) {
      if (/(^|\s)course-1(\s|$)/.test(snap.bodyClass)) { rec.path = rec.html = null; return; } // a site page, such as the contact page
      throw new SkipError(''); // belongs to another course
    }
    rec.html = snap.html; rec.url = snap.url; rec.title = snap.title;
    rec.path = rec.key === this.rules.courseUrl ? 'index.html' : this.disk.uniquePath('pages/' + this.pageName(rec.key));
    const doc = new DOMParser().parseFromString(snap.html, 'text/html');
    this.outline.collect(doc);
    this.discover(doc, snap.url, rec);
    for (const m of snap.missing) this.report.failed.push([`${rec.title} (${m})`, rec.key, t('incomplete')]);
    this.count.pages++;
    this.ui.log(this.pageTitle(rec), 'i-page');
  }
  // Loads a page in a tab, retrying if it fails
  async load(tab, url) {
    for (let i = 0; ; i++) {
      let err;
      try {
        const snap = await this.tabs.render(tab, url);
        if (this.net.loginUrl(snap.url) || snap.bodyId === 'page-login-index') err = new Error(t('noAccess'));
        else if (snap.status >= 400) { err = new Error(httpErrorText(snap.status)); if (snap.status < 500 && snap.status !== 429) throw Object.assign(err, { fatal: true }); }
        else return snap;
      } catch (e) {
        if (e.fatal || e instanceof StopError) throw e; err = e;
        const at = await chrome.tabs.get(tab).catch(() => null); // while it is still loading, the address is that of the previous page
        const why = !at?.pendingUrl && this.rules.filterReason(at?.url || '', this.interactive); // redirected to something that must not be opened
        if (why) throw new SkipError(reasonText(why));
      }
      if (i > 1) throw err;
      await this.net.ensureSession();
      await new Promise(r => setTimeout(r, 500 * (i + 1)));
    }
  }
  pageName(key) {
    const u = new URL(key);
    const p = u.pathname.slice(new URL(this.rules.root).pathname.replace(/\/$/, '').length).split('/').filter(Boolean);
    const base = p[0] === 'mod' ? [p[1], p.at(-1) === 'view.php' ? '' : p.at(-1)] : [p.join('-')];
    return safeName([...base, ...[...u.searchParams].map(([k, v]) => (k === 'id' ? v : k + v))].filter(Boolean).join('-').replace(/\.php/g, ''), 60) + '.html';
  }
  // Queues everything that a page links to or embeds
  /** @param {Document} doc @param {string} base @param {Rec} rec */
  discover(doc, base, rec) {
    const ctxOf = el => {
      const m = el.closest('[id^="module-"]');
      if (m) return { cmid: m.id.slice(7) };
      const s = el.closest('li.section');
      return { cmid: rec.cmid, section: s ? (s.dataset.id || s.id) : rec.section };
    };
    for (const el of doc.querySelectorAll('[onclick]')) { const w = popupUrl(el); if (w) this.add(abs(w, base), ctxOf(el)); }
    for (const el of doc.querySelectorAll('a[href],area[href]')) {
      if (el.closest('.commands,.usermenu')) continue;
      const u = abs(el.getAttribute('href'), base);
      if (!u || (el.closest('footer,#page-footer,.navbar') && this.rules.classify(u).mod)) continue; // site-wide links that appear on every page
      if (!this.add(u, ctxOf(el)) && el.closest('#region-main,[role="main"],main')) this.addExternal(u, { ...ctxOf(el), where: this.pageTitle(rec) });
    }
    for (const el of doc.querySelectorAll('video[src],audio[src],source[src],track[src],iframe[src],embed[src],object[data]')) {
      const u = abs(el.getAttribute('src') || el.getAttribute('data'), base);
      if (!u) continue;
      if (!this.add(u, ctxOf(el)) && /^http/.test(u) && el.localName !== 'track') this.addExternal(u, { ...ctxOf(el), where: this.pageTitle(rec) });
      const why = /^i?frame$/.test(el.localName) && this.rules.classify(u).kind === 'internal' && this.rules.filterReason(u, this.interactive);
      if (why && !this.recs.has(u)) { this.recs.set(u, { key: u, status: 'skipped' }); this.reportSkipped(this.pageTitle(rec), u, reasonText(why) || t('outside')); } // the page would show a gap here instead of a link
    }
    for (const f of doc.querySelectorAll('iframe[srcdoc]')) {
      const d = new DOMParser().parseFromString(f.getAttribute('srcdoc'), 'text/html');
      this.discover(d, d.documentElement.dataset.moBase || base, rec);
    }
  }

  // ---------- Results ----------
  // Resolves an address to its location in the copy
  /** @param {string} url @returns {{ path?: string, external?: string } | null} */
  resolve(url) { // => { path } | { external } | null
    const c = this.rules.classify(url);
    if (c.kind === 'external') { const path = this.recs.get(withoutHash(url))?.path; return path ? { path } : null; }
    if (c.kind !== 'page' && c.kind !== 'file') return null;
    let r = this.recs.get(c.key);
    for (let i = 0; r?.alias && i < 5; i++) r = this.recs.get(r.alias);
    return r?.path ? { path: r.path } : r?.external ? this.resolve(r.external) || { external: r.external } : null;
  }
  // Display name of an item that could not be saved
  /** @param {Rec} r */
  displayName(r) {
    const file = decode(new URL(r.key).pathname.split('/').pop());
    return r.title || (r.kind !== 'file' && this.outline.cms.get(r.cmid)?.name) || file || r.key;
  }
  /** @param {Rec} r */
  pageTitle(r) { return (/\/view\.php\?id=\d+$/.test(r.key) && this.outline.cms.get(r.cmid)?.name) || (r.title || '').split(' | ')[0]; }
  // [title, path, section, text] of every page and file
  indexRows() {
    const out = [];
    for (const r of this.recs.values()) {
      if (!r.path || r.alias) continue;
      if (r.path.startsWith('files/')) { const p = r.path.split('/'); out.push([p.pop(), r.path, p.slice(1).join(' / '), r.text || '']); continue; }
      out.push([this.pageTitle(r), r.path, this.outline.sections.get(this.outline.cms.get(r.cmid)?.section) || '', r.text || '']);
    }
    return out;
  }
}
