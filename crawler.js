import { Rules, whyNot, hasSecret, decode, outsideFile, watchable, headerName, parsePluginfile, safeName, relPath } from './rules.js';
import { quicken, waitReady, snapshot } from './capture.js';
import { clean } from './clean.js';
import { documentText } from './texts.js';
import { t } from './i18n.js';

const STATE = 'export-data.json';
const INDEX = /^assets\/search-[\w-]+\.(js|html)$/, INDEXES = /^search(-[\da-f-]{36})?\.(js|html)$/;
// Only the exporter's own script may run in the copy, whatever a course page contains
const POLICY = "script-src file: 'self'";
export const LIBRARY = 'Moodle.html';
const MARK = '<meta name="generator" content="Moodle Offline Exporter">';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const EXT = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/svg+xml': '.svg', 'image/webp': '.webp',
  'image/x-icon': '.ico', 'image/vnd.microsoft.icon': '.ico', 'text/css': '.css',
};
// Addresses that change whenever the teacher changes the file
const REVISION = /\/mod_(resource|folder|page)\/content\/\d+\//;
const sameFile = key => key.replace(REVISION, m => m.replace(/\d+\/$/, '')); // the same for every revision of a file
const isHtml = t => /^(text\/html|application\/xhtml)/i.test(t || '');
const abs = (v, base) => { try { return new URL(v, base).href; } catch { return null; } };
const refusal = status => status === 404 || status === 410 ? t('notThere') : status === 401 || status === 403 ? t('noAccess') : t('serverError', status);
const noHash = u => u.split('#')[0];
const ownTitle = el => /^((youtube )?video player)?$/i.test(el.title.trim()) ? '' : el.title.trim(); // of an embedded video

class SkipError extends Error {}
export class StopError extends Error {}
export class DiskError extends Error {}   // nothing more can be saved, so there is no point in going on
// The browser or the antivirus did not let a file be kept: Chromium rejects close() with an AbortError, once the file
// is already deleted or before it takes its place. Trying again would only raise another alert
class RefusedError extends Error { fatal = true; }
// Only for opening and closing the file: a download that breaks off is another matter, and is tried again
const refusable = work => work.catch(e => { throw e.name === 'AbortError' ? new RefusedError(t('blocked')) : e; });

const STALL = 60000;               // a connection silent for this long is given up
const HUSH = 15000;                // the same for the pictures of other sites, which may be long gone
const LOAD = 45000;                // a page that has not begun by then is given up
const NOTE = 5000;                 // how often what is already saved is written down
const CHECK = 16000;               // time for another site to check the browser
const FREEZE = 90000;              // so is a page that does not answer
function within(ms, promise) {
  let timer;
  return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error(t('stalled')), { stalled: true })), ms); })]).finally(() => clearTimeout(timer));
}

// Servers that compress mark the tag of a file in their own way: W/"abc", "abc-gzip"
const bareTag = tag => (tag || '').replace(/^W\//, '').replace(/"/g, '').replace(/[-;](gzip|br|zstd|deflate)$/, '');

function limiter(n) {
  let active = 0; const wait = [];
  return async fn => {
    if (active >= n) await new Promise(r => wait.push(r)); else active++;
    try { return await fn(); } finally { const next = wait.shift(); if (next) next(); else active--; }
  };
}

// What an export left written in its folder, or null
export async function readState(dir) {
  try { return JSON.parse(await (await (await dir.getFileHandle(STATE)).getFile()).text()); } catch { return null; }
}

// Where to put the courses, given the folder the user chose. In one with other things in it, a folder of their
// own, so that nothing gets mixed. => null if it is the copy of a course other than `course`
export async function homeFor(dir, course) {
  const own = await readState(dir);
  if (own) return own.course === course ? dir : null;
  let empty = true;
  for await (const [name, h] of dir) {
    empty = false;
    if (name === LIBRARY || (h.kind === 'directory' && await readState(h))) return dir;
  }
  return empty || /moodle/i.test(dir.name) ? dir : dir.getDirectoryHandle('Moodle', { create: true });
}

// Every address in a stylesheet, replaced by what swap gives for it; null leaves it as it is
export async function swapUrls(text, swap) {
  const re = /@import\s+(?:url\(\s*)?(['"]?)([^'")\s;]+)\1\s*\)?|url\(\s*(?:"([^"]*)"|'([^']*)'|([^'")\s]*))\s*\)/g;
  const jobs = [];
  text.replace(re, (m, _q, imp, a, b, c) => { jobs.push(swap(imp || a || b || c || '')); return m; });
  const out = await Promise.all(jobs); let i = 0;
  return text.replace(re, (m, _q, imp) => { const v = out[i++]; if (v === null) return m; return imp ? `@import url("${v}")` : `url("${v}")`; });
}

export class Exporter {
  // ui: { title(text), log(msg), item('page'|'file', name), stats(obj), preparing(part done, from 0 to 1),
  //       pause('login'|'offline'): Promise that ends when it is worth trying again, resume() }
  constructor({ root, course, dir, maxMB = 0, interactive = false, linked = false, ui }) {
    this.rules = new Rules(root, course);
    this.parent = dir; this.maxBytes = maxMB ? maxMB * 1048576 : 0;
    this.interactive = interactive; this.linked = linked; this.ui = ui;
    this.recs = new Map();       // key -> record of a page or file
    this.queue = []; this.running = 0;
    this.later = [];             // failed once: tried again when everything else is done
    this.assets = new Map();     // url -> Promise<path|null>
    this.silent = new Set();     // other sites that do not answer
    this.checks = new Map();     // folder of another site -> Promise: whether it gives its files after checking the browser
    this.sheets = [];            // stylesheets being finished: { run, done }
    this.hurry = false;          // stopped while the pages were written: take nothing more from the network
    this.taken = new Set();      // paths in use, lower case because Windows and macOS ignore case
    this.dirs = new Map();
    this.actDirs = new Map();    // cmid -> folder
    this.cms = new Map();        // cmid -> { name, section }
    this.sections = new Map();   // section id -> folder name
    this.sectionOrder = 0;
    this.guards = []; this.report = { external: new Map(), failed: [], skipped: [], fresh: [], lost: [] }; // lost: [file, why, what the copy cannot do without it]
    this.net = limiter(6); this.save = limiter(4);
    this.read = limiter(2); this.reading = new Map(); // file being read for the search -> Promise
    this.stopped = false; this.halt = new AbortController(); this.tabs = []; this.prev = {}; this.files = {}; this.pending = {};
    this.count = { pages: 0, files: 0, bytes: 0, reused: 0 };
  }

  stop(why = t('stopped')) { // whatever is still waiting for an answer ends too
    this.stopped = true; this.why = why; this.halt.abort(new StopError(why));
    chrome.tabs.remove(this.tabs.splice(0)).catch(() => {}); this.wake();
  }
  check() { if (this.stopped) throw new StopError(this.why || t('stopped')); }
  // Ends with the promise, or as soon as the export is stopped
  orStop(promise) {
    const { signal } = this.halt; let end;
    return Promise.race([promise, new Promise((_, no) => { end = () => no(signal.reason); if (signal.aborted) end(); else signal.addEventListener('abort', end); })]).finally(() => signal.removeEventListener('abort', end));
  }
  // Stopped, but what there is still makes a copy that works
  finishEarly() { this.partial = true; this.stopped = false; this.halt = new AbortController(); this.ui.log(t('finishing')); }
  stats() { this.ui.stats({ ...this.count, left: this.queue.length + this.running + this.later.length, failed: this.report.failed.length }); }

  // ---------- Disk ----------
  async getDir(path) {
    if (!path) return this.out;
    if (!this.dirs.has(path)) {
      const i = path.lastIndexOf('/');
      this.dirs.set(path, this.getDir(i < 0 ? '' : path.slice(0, i)).then(d => d.getDirectoryHandle(path.slice(i + 1), { create: true })).catch(e => { this.dirs.delete(path); throw e; }));
    }
    return this.dirs.get(path);
  }
  async handle(path, create = true) {
    const i = path.lastIndexOf('/');
    return (await this.getDir(i < 0 ? '' : path.slice(0, i))).getFileHandle(path.slice(i + 1), { create });
  }
  async write(path, data) {
    const once = () => within(STALL, this.disk(async () => { // an antivirus can hold a file for long
      const w = await refusable((await this.handle(path)).createWritable());
      try { await w.write(data); await refusable(w.close()); } catch (e) { await w.abort().catch(() => {}); throw e; }
    }));
    return once().catch(e => { if (e instanceof DiskError || e instanceof RefusedError) throw e; this.check(); return once(); })
      .catch(async e => { if (e instanceof RefusedError) await this.sweep(path); throw e; });
  }
  async remove(path) { try { const i = path.lastIndexOf('/'); await (await this.getDir(path.slice(0, i < 0 ? 0 : i))).removeEntry(path.slice(i + 1)); } catch { /* it is not there */ } }
  // A file refused before it took its place leaves an empty one, unless there was one from before
  async sweep(path) { if (await this.handle(path, false).then(h => h.getFile()).then(f => !f.size, () => false)) await this.remove(path); }
  // A file of the copy itself, without which it still works, less what `lost` says. => whether it was saved
  async own(path, data, lost) {
    try { await this.write(path, data); return true; }
    catch (e) { if (e instanceof StopError || e instanceof DiskError) throw e; this.report.lost.push([path, e.message, lost]); return false; }
  }
  // Tells a file that cannot be saved from a disk that is full or gone
  async disk(work) {
    try { return await work(); }
    catch (e) {
      if (e.name === 'QuotaExceededError') throw new DiskError(t('diskFull'));
      if (/^(NotAllowed|NotFound|InvalidState)Error$/.test(e.name)) {
        try { await this.out.keys().next(); await this.out.getDirectoryHandle('assets', { create: true }); } catch { throw new DiskError(t('folderLost')); }
      }
      throw e;
    }
  }
  // A path that nothing else uses. key: the file it is for, which may take the one it, or an earlier revision of it, had
  unique(path, key) {
    const free = p => {
      const low = p.toLowerCase(), owner = this.owners?.get(low);
      return !this.taken.has(low) && (!owner || owner === key || (key && sameFile(owner) === sameFile(key) && !this.recs.has(owner)));
    };
    let p = path;
    const m = path.match(/^(.*?)(\.[^./]{1,8})?$/s);
    for (let n = 2; !free(p); n++) p = `${m[1]} (${n})${m[2] || ''}`;
    this.taken.add(p.toLowerCase());
    return p;
  }

  // ---------- Network ----------
  // The pages where a login or enrolment is asked for, not the pictures kept beside them
  loginUrl(u) { return u.startsWith(this.rules.root + '/') && /^\/(login|enrol|auth)(\/([^?#]*\/)?([^/?#]+\.php(\/[^?#]*)?)?)?([?#]|$)/.test(u.slice(this.rules.root.length)); }

  // => null if all is well, or why not: 'login' | 'offline' | 'closed'
  async trouble() {
    try {
      const r = await within(STALL, fetch(this.rules.courseUrl, { credentials: 'include', cache: 'no-store' }));
      r.body?.cancel();
      if (r.status >= 500 || r.status === 429) return 'offline';
      if (r.url.startsWith(this.rules.root + '/') && /^\/(course\/(view|section)\.php|mod\/)/.test(r.url.slice(this.rules.root.length))) return null;
      if (!r.url.startsWith(this.rules.root + '/') || r.url.startsWith(this.rules.root + '/login/')) return 'login';
      return await this.loggedIn() ? 'closed' : 'login'; // sent elsewhere
    } catch {
      try { // a login page on another site cannot be read, but the redirect to it shows that Moodle is up
        const r = await within(STALL, fetch(this.rules.courseUrl, { credentials: 'include', cache: 'no-store', redirect: 'manual' }));
        if (r.type !== 'opaqueredirect') return 'offline';
        return await this.loggedIn().catch(() => false) ? null : 'login'; // or the course leads to an activity that is not opened: doPage says which
      } catch { return 'offline'; }
    }
  }
  // Whether a page that needs a login opens
  async loggedIn() {
    const mine = `${this.rules.root}/user/preferences.php`;
    const r = await within(STALL, fetch(mine, { credentials: 'include', cache: 'no-store' }));
    r.body?.cancel();
    return r.ok && r.url.startsWith(mine);
  }
  // Session expired, network down or server overloaded: pause until it is over
  async ensureSession() {
    this.checking ??= (async () => {
      for (let why; (why = await this.trouble());) { this.check(); if (why === 'closed') throw Object.assign(new Error(t('courseClosed')), { fatal: true }); await this.orStop(this.ui.pause(why)); this.check(); }
      this.ui.resume();
    })().finally(() => { this.checking = null; });
    return this.checking;
  }
  async get(url, patience = STALL, headers = {}) {
    const own = url.startsWith(this.rules.root + '/');
    for (let i = 0; ; i++) {
      this.check();
      let err;
      try {
        const ctl = new AbortController();
        const r = await within(patience, fetch(url, { headers, credentials: own ? 'include' : 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.any([ctl.signal, this.halt.signal]) })).catch(e => { ctl.abort(); throw e; });
        r.giveUp = () => ctl.abort(new Error(t('stalled')));
        if (own && this.loginUrl(r.url)) { r.body?.cancel(); err = new Error(t('noAccess')); }
        else if (r.ok || r.status === 304) return r;
        else { r.body?.cancel(); err = new Error(refusal(r.status)); if (r.status < 500 && r.status !== 429) throw Object.assign(err, { fatal: true, gone: true }); }
      } catch (e) { if (e.fatal || e instanceof StopError) throw e; err = e; }
      if (i >= (own ? 2 : 0)) throw err;
      await this.ensureSession();
      await new Promise(r => setTimeout(r, 500 * (i + 1)));
    }
  }

  // The body of a response, given up if it falls silent halfway
  watch(r, each = () => {}) {
    let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(r.giveUp, STALL); };
    alive();
    return r.body.pipeThrough(new TransformStream({
      transform: (c, out) => { alive(); this.check(); each(c); out.enqueue(c); },
      flush: () => clearTimeout(timer),
    }));
  }
  bytes(r) { return r.body ? new Response(this.watch(r)).arrayBuffer() : r.arrayBuffer(); }

  // ---------- Queue ----------
  add(url, ctx = {}) {
    const c = this.rules.classify(url);
    if (c.kind !== 'page' && c.kind !== 'file') return null;
    const reason = c.mod && whyNot(c.mod, this.interactive);
    if (reason) {
      if (!this.recs.has(c.key)) {
        this.recs.set(c.key, { key: c.key, status: 'skipped' });
        this.report.skipped.push([this.cms.get(c.cmid)?.name || c.key, c.key, t(reason)]);
      }
      return c.key;
    }
    if (!this.recs.has(c.key)) {
      const rec = { key: c.key, kind: c.kind, mod: c.mod, cmid: c.cmid || ctx.cmid, section: ctx.section, pack: ctx.pack, status: 'queued' };
      this.recs.set(c.key, rec); this.queue.push(rec);
    }
    return c.key;
  }
  async drain() {
    const lanes = [];
    const lane = async (kind, tab) => {
      for (;;) {
        this.check();
        const i = this.queue.findIndex(r => r.kind === kind);
        if (i < 0) {
          if (!this.queue.length && !this.running) {
            if (!this.later.length) return;
            this.queue.push(...this.later.splice(0)); this.wake(); continue;
          }
          await new Promise(r => { (this.idle ??= []).push(r); });
          continue;
        }
        const [rec] = this.queue.splice(i, 1);
        this.running++;
        try { await (kind === 'page' ? this.doPage(rec, tab) : this.doFile(rec)); rec.status = rec.status === 'queued' ? 'done' : rec.status; }
        catch (e) {
          if (e instanceof StopError || e instanceof DiskError) { this.queue.push(rec); throw e; }
          if (e instanceof SkipError) { rec.status = 'skipped'; this.report.skipped.push([rec.title || this.cms.get(rec.cmid)?.name || rec.key, rec.key, e.message]); }
          else if (!rec.again && !e.fatal) { rec.again = true; this.later.push(rec); }
          else { rec.status = 'failed'; this.report.failed.push([this.nameOf(rec), rec.key, e.message]); this.ui.log(`${t('failed')}: ${this.nameOf(rec)}`); }
        } finally {
          this.running--; this.stats(); this.wake();
        }
      }
    };
    for (const t of this.tabs) lanes.push(lane('page', t));
    for (let i = 0; i < 4; i++) lanes.push(lane('file'));
    try { await Promise.all(lanes); } catch (e) { this.stop(); await Promise.allSettled(lanes); throw e; }
  }
  wake() { const w = this.idle || []; this.idle = null; w.forEach(f => f()); }

  // What rec turned out to be after a redirect, or null if something else already stands for it
  become(rec, key, kind) {
    rec.alias = key;
    const known = this.recs.get(key);
    if (known) return known.from === rec ? known : null;   // its own, from an attempt that failed
    const f = { ...rec, key, kind, alias: undefined, from: rec, status: 'done' };
    this.recs.set(key, f); return f;
  }

  // ---------- Pages ----------
  async doPage(rec, tab) {
    let url = rec.key;
    if (rec.mod === 'url') { // with forceview a URL activity does not redirect, so its real address can be read
      const r = await this.get(rec.key + '&forceview=1');
      const d = new DOMParser().parseFromString(new TextDecoder().decode(await this.bytes(r)), 'text/html');
      const a = d.querySelector('.urlworkaround a[href]');
      const to = a && abs(a.getAttribute('href'), r.url);
      if (/^https?:/.test(to)) { rec.external = to; const name = this.cms.get(rec.cmid)?.name; if (!this.addOutside(to, { cmid: rec.cmid, section: rec.section, label: name })) this.noteExternal(to, name); return; }
      url = r.url;
    }
    if (rec.mod === 'resource' || rec.mod === 'url') { // these may turn out to be a file; any other page is opened just once
      const r = await this.get(url);
      if (!isHtml(r.headers.get('content-type')) || this.rules.classify(r.url).kind === 'file') {
        const c = this.rules.classify(r.url);     // mod/resource redirected to its file
        const f = c.kind === 'file' ? this.become(rec, c.key, 'file') : rec;
        if (!f) { r.body?.cancel(); return; }
        f.main = f !== rec;
        try { return await this.saveFile(f, r); }
        catch (e) { if (e instanceof StopError || e instanceof SkipError || e instanceof DiskError || e.fatal) throw e; await this.ensureSession(); return this.doFile(f); }
      }
      r.body?.cancel();
    }
    let snap;
    for (let i = 0; ; i++) {
      let err;
      try {
        snap = await this.render(tab, url);
        if (this.loginUrl(snap.url) || snap.bodyId === 'page-login-index') err = new Error(t('noAccess'));
        else if (snap.status >= 400) { err = new Error(refusal(snap.status)); if (snap.status < 500 && snap.status !== 429) throw Object.assign(err, { fatal: true }); }
      } catch (e) {
        if (e.fatal || e instanceof StopError) throw e; err = e;
        const at = await chrome.tabs.get(tab).catch(() => null); // still on its way: the address is that of the page before
        const why = !at?.pendingUrl && this.rules.whyBlocked(at?.url || '', this.interactive); // led somewhere that is not opened
        if (why) throw new SkipError(t(why));
      }
      if (!err) break;
      if (i > 1) throw err;
      await this.ensureSession();
      await new Promise(r => setTimeout(r, 500 * (i + 1)));
    }
    const fin = this.rules.classify(snap.url);
    if (fin.kind !== 'page') throw new SkipError(t('outside'));
    const reason = fin.mod && whyNot(fin.mod, this.interactive);
    if (reason) throw new SkipError(t(reason));
    if (fin.key !== rec.key && rec.key === this.rules.courseUrl) { // a course made of one activity opens straight on it
      this.recs.set(fin.key, { key: fin.key, alias: rec.key, status: 'done' });
    } else if (fin.key !== rec.key) {            // redirected to another page: treat both as one
      rec = this.become(rec, fin.key, 'page');
      if (!rec) return;
    }
    if (!new RegExp(`(^|\\s)course-${this.rules.course}(\\s|$)`).test(snap.bodyClass)) {
      if (/(^|\s)course-1(\s|$)/.test(snap.bodyClass)) { rec.path = rec.html = null; return; } // a page of the site itself, such as contact or legal notes
      throw new SkipError(t('otherCourse'));
    }
    rec.html = snap.html; rec.url = snap.url; rec.title = snap.title;
    rec.path = rec.key === this.rules.courseUrl ? 'index.html' : this.unique('pages/' + this.pageName(rec.key));
    const doc = new DOMParser().parseFromString(snap.html, 'text/html');
    this.learn(doc);
    this.discover(doc, snap.url, rec);
    for (const m of snap.missing) this.report.failed.push([`${rec.title} (${m})`, rec.key, t('incomplete')]);
    this.count.pages++;
    this.ui.log(this.pageTitle(rec), 'i-page');
  }
  pageName(key) {
    const u = new URL(key);
    const p = u.pathname.slice(new URL(this.rules.root).pathname.replace(/\/$/, '').length).split('/').filter(Boolean);
    const base = p[0] === 'mod' ? [p[1], p.at(-1) === 'view.php' ? '' : p.at(-1)] : [p.join('-')];
    return safeName([...base, ...[...u.searchParams].map(([k, v]) => (k === 'id' ? v : k + v))].filter(Boolean).join('-').replace(/\.php/g, ''), 60) + '.html';
  }
  async render(tabId, url) {
    this.check();
    const whole = await new Promise((resolve, reject) => {
      let started = false;
      const done = f => { chrome.tabs.onUpdated.removeListener(on); signal.removeEventListener('abort', halted); clearTimeout(timer); clearTimeout(early); f(); };
      const on = (id, ch) => { if (id !== tabId) return; if (ch.status === 'loading') { started = true; chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', injectImmediately: true, func: quicken }).catch(() => {}); } if (ch.status === 'complete' && started) done(() => resolve(true)); };
      const { signal } = this.halt, halted = () => done(() => reject(signal.reason));
      // Capture it anyway when a picture hangs, but not if the tab still shows the page before
      const shown = async () => { const tab = await chrome.tabs.get(tabId).catch(() => null); return started && tab && !tab.pendingUrl; };
      const early = setTimeout(async () => { if (await shown()) done(() => resolve(false)); }, LOAD / 3);
      const timer = setTimeout(async () => { done(await shown() ? () => resolve(false) : () => reject(new Error(t('stalled')))); }, LOAD);
      chrome.tabs.onUpdated.addListener(on); signal.addEventListener('abort', halted);
      chrome.tabs.update(tabId, { url }).catch(e => done(() => reject(e)));
    });
    const thaw = setTimeout(() => chrome.tabGroups.update(this.group, { collapsed: false }).catch(() => {}), 20000); // in case it was frozen all the same
    try {
      const [ready] = await this.orStop(within(FREEZE, chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: waitReady, args: [whole] })));
      const [r] = await this.orStop(within(FREEZE, chrome.scripting.executeScript({ target: { tabId }, func: snapshot })));
      if (!r?.result) throw new Error(t('captureFailed'));
      if (ready?.result?.length > 5) r.result.html = r.result.html.replaceAll(ready.result, '');
      return r.result;
    } finally { clearTimeout(thaw); }
  }

  // Learn the section order and each activity's name and section from the course page and course index
  learn(doc) {
    const text = el => { if (!el) return ''; const c = el.cloneNode(true); c.querySelectorAll('.accesshide,.sr-only,.visually-hidden').forEach(x => x.remove()); return c.textContent.replace(/\s+/g, ' ').trim(); };
    const section = (id, num, name) => {
      if (!id) return null;
      if (!this.sections.has(id)) {
        const n = /^\d+$/.test(num || '') ? num : String(this.sectionOrder); this.sectionOrder++;
        this.sections.set(id, safeName(`${n.padStart(2, '0')} - ${name || 'Section'}`, 40));
      }
      return id;
    };
    for (const s of doc.querySelectorAll('.courseindex-section[data-id]')) {
      const id = section(s.dataset.id, s.dataset.number, text(s.querySelector('[data-for="section_title"]')));
      for (const c of s.querySelectorAll('[data-for="cm"][data-id]')) {
        if (c.closest('.courseindex-section') === s && !this.cms.has(c.dataset.id)) this.cms.set(c.dataset.id, { name: text(c.querySelector('.courseindex-link')) || c.dataset.id, section: id });
      }
    }
    for (const s of doc.querySelectorAll('li.section[id^="section-"]')) {
      const id = section(s.dataset.id || s.id, s.dataset.number || s.id.slice(8), text(s.querySelector('.sectionname')) || s.getAttribute('aria-label'));
      for (const m of s.querySelectorAll('[id^="module-"]')) {
        const cmid = m.id.slice(7);
        if (/^\d+$/.test(cmid) && !this.cms.has(cmid)) this.cms.set(cmid, { name: m.querySelector('[data-activityname]')?.dataset.activityname || text(m.querySelector('.instancename')) || cmid, section: id });
      }
    }
  }
  discover(doc, base, rec) {
    const ctxOf = el => {
      const m = el.closest('[id^="module-"]');
      if (m) return { cmid: m.id.slice(7) };
      const s = el.closest('li.section');
      return { cmid: rec.cmid, section: s ? (s.dataset.id || s.id) : rec.section };
    };
    for (const el of doc.querySelectorAll('[onclick]')) { const w = this.popup(el); if (w) this.add(abs(w, base), ctxOf(el)); }
    for (const el of doc.querySelectorAll('a[href],area[href]')) {
      if (el.closest('.commands,.usermenu')) continue;
      const u = abs(el.getAttribute('href'), base);
      if (!u || (el.closest('footer,#page-footer,.navbar') && this.rules.classify(u).mod)) continue; // the same on every page of the site
      if (!this.add(u, ctxOf(el)) && el.closest('#region-main,[role="main"],main')) this.addOutside(u, { ...ctxOf(el), where: this.pageTitle(rec) });
    }
    for (const el of doc.querySelectorAll('video[src],audio[src],source[src],track[src],iframe[src],embed[src],object[data]')) {
      const u = abs(el.getAttribute('src') || el.getAttribute('data'), base);
      if (!u) continue;
      if (!this.add(u, ctxOf(el)) && /^http/.test(u) && el.localName !== 'track' && this.rules.classify(u).kind === 'external' && !this.addOutside(u, { ...ctxOf(el), where: this.pageTitle(rec) })) this.noteExternal(u, ownTitle(el) || this.pageTitle(rec));
      const why = /^i?frame$/.test(el.localName) && this.rules.classify(u).kind === 'internal' && this.rules.whyBlocked(u, this.interactive);
      if (why && !this.recs.has(u)) { this.recs.set(u, { key: u, status: 'skipped' }); this.report.skipped.push([this.pageTitle(rec), u, t(why)]); }
    }
    for (const f of doc.querySelectorAll('iframe[srcdoc]')) {
      const d = new DOMParser().parseFromString(f.getAttribute('srcdoc'), 'text/html');
      this.discover(d, d.documentElement.dataset.moBase || base, rec);
    }
  }
  popup(el) { const m = (el.getAttribute('onclick') || '').match(/window\.open\(\s*['"]([^'"]+)['"]/); return m && m[1].replace(/\\\//g, '/'); }
  noteExternal(url, where, why = '') { url = watchable(url); if (url && !this.report.external.has(url)) this.report.external.set(url, [where || '', why]); }
  // A file on another site, saved if the user chose so or has it from before. True if it will be tried
  addOutside(url, { label, where, ...ctx }) {
    if (this.rules.classify(url).kind !== 'external') return false;
    const key = noHash(url), source = outsideFile(key);
    if (!source || !(this.linked || this.prev[key])) return false;
    if (!this.recs.has(key)) { const rec = { key, kind: 'file', source, label, where: label || where, ...ctx, status: 'queued' }; this.recs.set(key, rec); this.queue.push(rec); }
    return true;
  }
  // Some sites answer a browser with a page that makes it work for a moment, against robots that take everything, and
  // then let its address in. Their own page does it, in a tab. It is opened at the folder of the file, because the file
  // itself could end up among the downloads. Three folders of a site are tried. True if the file comes afterwards
  async passCheck(url) {
    const folder = new URL('.', url).href, { origin } = new URL(url);
    if (!this.checks.has(folder)) {
      if ([...this.checks.keys()].filter(f => f.startsWith(origin + '/')).length >= 3) return false;
      this.checks.set(folder, this.openCheck(folder, url));
    }
    return this.checks.get(folder);
  }
  async openCheck(folder, url) {
    const tab = await chrome.tabs.create({ url: folder, active: false, windowId: (await chrome.tabs.getCurrent())?.windowId });
    try {
      await chrome.tabs.update(tab.id, { muted: true }); await chrome.tabs.group({ tabIds: tab.id, groupId: this.group }).catch(() => {});
      for (let i = 0; i < 8; i++) {
        await this.orStop(new Promise(r => setTimeout(r, CHECK / 8)));
        const r = await this.get(url); r.body?.cancel();
        if (!isHtml(r.headers.get('content-type'))) return true;
      }
      return false;
    } finally { chrome.tabs.remove(tab.id).catch(() => {}); }
  }
  async doOutside(rec) {
    try {
      const page = r => isHtml(r.headers.get('content-type')) && (r.body?.cancel(), true);
      let r = await this.get(rec.source);
      if (page(r)) { // asks to log in, is no longer there, or a check comes first
        if (rec.source !== rec.key || r.redirected || !await this.passCheck(rec.source) || page(r = await this.get(rec.source))) throw new Error('a page');
      }
      await this.saveFile(rec, r);
    } catch (e) {
      if (e instanceof StopError || e instanceof SkipError || e instanceof DiskError || e instanceof RefusedError) throw e;
      if (e instanceof TypeError && !navigator.onLine) await this.ensureSession();
      rec.status = 'skipped'; this.noteExternal(rec.key, rec.where, t('notPublic'));
    }
  }

  // ---------- Files ----------
  async doFile(rec) {
    const old = this.prev[rec.key], kept = old && await this.usable(old);
    if (kept && (rec.source || REVISION.test(rec.key))) return this.reuse(rec, old);
    if (rec.source) return this.doOutside(rec);
    for (let i = 0; ; i++) {
      try {
        const r = await this.get(rec.key, STALL, kept && old.etag ? { 'if-none-match': `"${bareTag(old.etag)}"` } : {}); // Moodle's tag is a hash of the content
        const same = old?.etag ? bareTag(r.headers.get('etag')) === bareTag(old.etag) : +r.headers.get('content-length') === old?.size;
        if (kept && (r.status === 304 || same)) { r.body?.cancel(); return this.reuse(rec, old, r.headers.get('etag')); }
        return await this.saveFile(rec, r);
      } catch (e) { // connection lost midway: start the file over
        if (kept && e.gone) return this.reuse(rec, old); // the teacher took it away, but it is still in the copy
        if (e instanceof StopError || e instanceof SkipError || e instanceof DiskError || e.fatal || i >= 2) throw e;
        await this.ensureSession();
      }
    }
  }
  // On a repeat export, a file that is still there and has not changed is not downloaded again
  async usable(old) {
    if (old.html || !String(old.path).startsWith('files/') || this.taken.has(old.path.toLowerCase())) return false;
    try { return (await (await this.handle(old.path, false)).getFile()).size === old.size; } catch { return false; }
  }
  reuse(rec, old, etag) {
    this.taken.add(old.path.toLowerCase()); rec.path = old.path; this.files[rec.key] = etag ? { ...old, etag } : old;
    this.count.files++; this.count.reused++; this.readText(rec);
    if (this.broughtLately(rec.key)) this.isNew(rec);
  }
  // By an export that was stopped, which did not get to say so. It also noted down the files that were there already
  broughtLately(key) {
    const now = this.pending[key], was = this.last?.files?.[key];
    return !!now && !(was && was.path === now.path && was.size === now.size && (!was.etag || !now.etag || bareTag(was.etag) === bareTag(now.etag)));
  }
  sectionOf(rec) { return (rec.path.match(/^files\/\d+ - ([^/]+)\//)?.[1] || this.sections.get(rec.section) || '').replace(/^\d+ - /, ''); }
  isNew(rec) { if (this.since && !rec.pack) this.report.fresh.push([rec.path.split('/').pop(), rec.path, this.before.has(rec.path), this.sectionOf(rec)]); }
  // Whether a file already has this very content
  async holds(path, buf) {
    try {
      const file = await (await this.handle(path, false)).getFile(); if (file.size !== buf.byteLength) return false;
      const a = new Uint8Array(await file.arrayBuffer()), b = new Uint8Array(buf); return a.every((x, i) => x === b[i]);
    } catch { return false; }
  }
  place(rec, html) {
    const p = rec.source ? { dirs: [], name: rec.title } : parsePluginfile(rec.key);
    const cm = this.cms.get(rec.cmid);
    let sec = cm?.section || rec.section;
    if (p.component === 'course' && p.area === 'section' && this.sections.has(p.item)) sec = p.item;
    const top = 'files/' + (this.sections.get(sec) || 'Other');
    const dirs = p.dirs.map(d => safeName(d, 32));
    if (!cm || rec.label || (p.component === 'mod_resource' && !html && !rec.pack)) return this.unique([top, ...dirs, safeName(p.name, 64)].join('/'), rec.key);
    if (!this.actDirs.has(rec.cmid)) this.actDirs.set(rec.cmid, this.unique(`${top}/${safeName(cm.name, 32)}`));
    return this.unique([this.actDirs.get(rec.cmid), ...dirs, safeName(p.name, 64)].join('/'), rec.key);
  }
  outsideName(rec, r) { // a link that is an activity gives its name to the file
    let own = headerName(r.headers.get('content-disposition'));
    if (!own) try { own = decodeURIComponent(new URL(rec.key).pathname.split('/').pop()); } catch { own = 'file'; }
    const ext = own.match(/\.\w{1,8}$/)?.[0] || '';
    return rec.label ? rec.label + (rec.label.toLowerCase().endsWith(ext.toLowerCase()) ? '' : ext) : own;
  }
  async saveFile(rec, r) {
    const size = +r.headers.get('content-length') || 0;
    const name = rec.title = rec.source ? this.outsideName(rec, r) : parsePluginfile(r.url.includes('/pluginfile.php') ? r.url : rec.key).name;
    if (this.maxBytes && size > this.maxBytes) { r.body?.cancel(); throw new SkipError(t('tooLarge', (size / 1048576).toFixed(0))); }
    const html = isHtml(r.headers.get('content-type')) || /\.x?html?$/i.test(name);
    const old = this.prev[rec.key];
    if (rec.main && old && await this.usable(old)) { r.body?.cancel(); return this.reuse(rec, old); }
    let path = rec.dest ??= this.place(rec, html), same = false;
    if (html || /\.css$/i.test(name)) {           // an uploaded website: keep its folders and follow its references to the files beside it
      const buf = await this.bytes(r); const text = new TextDecoder().decode(buf);
      same = !!old && await this.holds(path, buf);
      if (!same) { await this.write(path, buf); this.count.bytes += buf.byteLength; }
      const refs = html
        ? [...new DOMParser().parseFromString(text, 'text/html').querySelectorAll('[src],[href],[data],[poster]')].map(e => e.getAttribute('src') || e.getAttribute('href') || e.getAttribute('data') || e.getAttribute('poster'))
        : [...text.matchAll(/url\(\s*['"]?([^'")]+)/g)].map(m => m[1]);
      const [host, tail = ''] = rec.key.split('/pluginfile.php/');
      const pack = `${host}/pluginfile.php/${tail.split('/').slice(0, 3).join('/')}/`; // same file area of the same activity
      for (const x of refs) { const u = x && abs(x, rec.key); if (u && u.startsWith(pack)) this.add(u, { cmid: rec.cmid, section: rec.section, pack: true }); }
      this.files[rec.key] = { path, size: buf.byteLength, html: true };
    } else {
      let n = 0;
      await this.save(() => this.disk(async () => {
        const open = async () => refusable((await this.handle(path)).createWritable());
        const w = await open().catch(e => { if (e instanceof RefusedError) throw e; // Windows does not take paths of more than 260 characters: try a shorter one
          const [top, section, ...rest] = path.split('/');
          path = rec.dest = this.unique([top, safeName(section, 12), safeName(rest.at(-1) || section, 32)].join('/'), rec.key); return open();
        });
        await this.watch(r, c => { n += c.byteLength; this.count.bytes += c.byteLength; }).pipeTo(w, { preventClose: true });
        if (size && n !== size && !r.headers.get('content-encoding')) { await w.abort(); throw new Error(t('incomplete')); }
        await refusable(w.close());
      })).catch(async e => { if (e instanceof RefusedError) await this.sweep(path); throw e; });
      this.files[rec.key] = { path, size: n, etag: r.headers.get('etag') || undefined };
    }
    rec.path = path; this.count.files++; if (same) this.count.reused++; this.readText(rec);
    if (!same || this.broughtLately(rec.key)) this.isNew(rec);
    if (Date.now() - this.noted > NOTE) { this.noted = Date.now(); this.saveState().catch(() => {}); } // in case the browser is closed
    this.ui.log(path.split('/').pop(), 'i-file');
  }

  // ---------- Styles, icons, images ----------
  asset(url, quiet) {   // quiet: decoration from CSS, which costs no content when missing; several are 404 in Moodle itself
    url = noHash(url);
    if (this.hurry) return Promise.resolve(this.assets.get(url)).catch(() => null);
    if (!this.assets.has(url)) {
      this.assets.set(url, this.fetchAsset(url).catch(e => {
        if (e instanceof StopError || e instanceof DiskError) throw e;
        if (!quiet || e instanceof RefusedError) this.report.failed.push([t('asset'), hasSecret(url) ? url.replace(/\.php.*/i, '.php') : url, e.message]);
        return null;
      }));
    }
    return this.assets.get(url);
  }
  async fetchAsset(url) {
    if (!this.rules.isAsset(url)) throw new Error(t('notAsset'));
    const { host } = new URL(url), own = url.startsWith(this.rules.root + '/');
    const { type, buf } = await this.net(async () => {
      if (this.silent.has(host)) throw new Error(t('stalled')); // it did not answer for another picture either
      const slow = setTimeout(() => this.ui.log(t('waiting', host)), 5000);
      try { const r = await this.get(url, own ? STALL : HUSH); return { type: (r.headers.get('content-type') || '').split(';')[0], buf: await this.bytes(r) }; }
      catch (e) { if (!own && e.stalled) this.silent.add(host); throw e; }
      finally { clearTimeout(slow); }
    });
    if (isHtml(type)) throw new Error(t('notAsset'));
    let name = safeName(decode(new URL(url).pathname.split('/').pop() || 'x'), 50);
    const ext = EXT[type]; if (ext && !(ext === '.jpg' && /\.jpe?g$/i.test(name)) && !name.toLowerCase().endsWith(ext)) name += ext;
    const path = this.unique('assets/' + name);
    // A stylesheet is finished later: two that import each other would wait for one another for good
    if (type === 'text/css') {
      const run = () => this.css(new TextDecoder().decode(buf), url, path).then(text => this.write(path, text)).catch(e => { if (e instanceof StopError || e instanceof DiskError) throw e; this.report.failed.push([t('asset'), url, e.message]); });
      const sheet = { run, done: run() }; sheet.done.catch(() => {}); this.sheets.push(sheet);
    } else await this.write(path, buf);
    return path;
  }
  // Fonts go inside the CSS: Firefox does not let a file:// page read a font from a parent folder
  async css(text, base, from) {
    return swapUrls(text, ref => this.cssRef(ref, base, from));
  }
  async cssRef(ref, base, from) {
    if (!ref || /^(data:|#|about:|blob:)/.test(ref)) return null;
    const u = abs(ref, base); if (!u) return null;
    if (this.rules.isAsset(u) && /\/font\.php\/|\.(woff2?|ttf|otf|eot)(\?|#|$)/i.test(u)) {
      if (/\.(eot|svg)(\?|#|$)/i.test(u)) return 'data:,';
      this.fonts ??= new Map(); const k = noHash(u);
      if (this.hurry) return (this.fonts.get(k) || Promise.resolve(u)).catch(() => u);
      if (!this.fonts.has(k)) this.fonts.set(k, this.net(async () => {
        const r = await this.get(k); const blob = new Blob([await this.bytes(r)], { type: r.headers.get('content-type') || '' });
        return new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(blob); });
      }).catch(e => { if (e instanceof StopError) throw e; return u; }));
      return this.fonts.get(k);
    }
    const p = await this.asset(u, true);
    return p ? relPath(from, p) : u;
  }

  // ---------- Rewriting ----------
  resolve(url) { // => { path } | { external } | null
    const c = this.rules.classify(url);
    if (c.kind === 'external') { const path = this.recs.get(noHash(url))?.path; return path ? { path } : null; }
    if (c.kind !== 'page' && c.kind !== 'file') return null;
    let r = this.recs.get(c.key);
    for (let i = 0; r?.alias && i < 5; i++) r = this.recs.get(r.alias);
    return r?.path ? { path: r.path } : r?.external ? this.resolve(r.external) || { external: r.external } : null;
  }
  // What stands for a frame that cannot open without connection: a link to it
  instead(doc, url, title) {
    const own = this.rules.classify(url).kind !== 'external';
    if (own && (hasSecret(url) || !/\/pluginfile\.php\/|\/mod\/\w+\/view\.php/.test(url))) return [];
    const u = new URL(url);
    const a = doc.createElement('a'), host = doc.createElement('small');
    if (own) { a.setAttribute('href', '#'); a.setAttribute('data-mo-online', url); }
    else { a.setAttribute('href', watchable(url)); a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noreferrer'); }
    a.className = 'mo-embed'; host.textContent = u.hostname.replace(/^www\./, '');
    a.append(...[title, host].filter(Boolean));
    return [a];
  }
  async rewrite(html, base, from, whole = true) { // whole: a page, not something embedded in one
    const doc = new DOMParser().parseFromString(html, 'text/html');
    base = doc.documentElement.dataset.moBase || base;
    doc.documentElement.removeAttribute('data-mo-base');
    const $ = s => [...doc.querySelectorAll(s)];
    const jobs = [];

    $('script,noscript,template,base,link[rel~="preload"],link[rel~="prefetch"],link[rel~="modulepreload"],link[rel~="preconnect"],link[rel~="dns-prefetch"],link[rel~="manifest"],meta[http-equiv],input[name="sesskey"],input[name="logintoken"],.toast-wrapper').forEach(e => e.remove());
    // Swap the video.js player for the browser's own
    for (const box of $('div.video-js')) {
      const v = box.querySelector('video,audio');
      if (!v) { // a video of YouTube
        let u = box.querySelector('iframe')?.src; try { u = JSON.parse(box.dataset.setupLazy || box.dataset.setup).sources[0].src; } catch { /* the address in its frame */ }
        const f = doc.createElement('iframe'); f.setAttribute('src', u || ''); f.title = box.title; box.replaceWith(f); continue;
      }
      const n = doc.createElement(box.classList.contains('vjs-audio') ? 'audio' : 'video');
      if (v.getAttribute('src') && !v.getAttribute('src').startsWith('blob:')) n.setAttribute('src', v.getAttribute('src'));
      if (v.getAttribute('poster')) n.setAttribute('poster', v.getAttribute('poster'));
      n.append(...v.querySelectorAll('source,track')); box.replaceWith(n);
    }
    for (const v of $('video,audio')) { v.setAttribute('controls', ''); v.removeAttribute('autoplay'); v.removeAttribute('class'); v.removeAttribute('data-setup-lazy'); if (v.localName === 'video') v.style.maxWidth = '100%'; }

    for (const el of $('[onclick]')) { const w = this.popup(el); if (w && el.localName === 'a') { const u = abs(w, base); if (this.resolve(u)) el.setAttribute('href', u); el.setAttribute('target', '_blank'); } }
    for (const el of $('*')) {
      for (const a of [...el.attributes]) if (/^on/i.test(a.name) || a.name === 'integrity' || a.name === 'crossorigin' || a.name === 'nonce' || (a.name !== 'href' && a.name !== 'srcdoc' && /sesskey/i.test(a.value))) el.removeAttribute(a.name);
      const st = el.getAttribute('style');
      if (st && /url\(/i.test(st)) jobs.push(this.css(st, base, from).then(v => el.setAttribute('style', v)));
    }
    for (const el of $('style')) if (/url\(|@import/i.test(el.textContent)) jobs.push(this.css(el.textContent, base, from).then(v => { el.textContent = v; }));

    for (const el of $('a[href],area[href]')) {
      const raw = el.getAttribute('href');
      if (!raw || /^(#|mailto:|tel:|data:)/i.test(raw)) continue;
      const u = abs(raw, base);
      if (!u || /^(javascript|blob):/i.test(u)) { el.setAttribute('href', '#'); continue; }
      const hash = u.includes('#') ? u.slice(u.indexOf('#')) : '';
      if (hash && noHash(u) === noHash(base)) { el.setAttribute('href', hash); continue; }
      const t = this.resolve(u);
      if (t?.path) { el.setAttribute('href', relPath(from, t.path) + hash); el.removeAttribute('download'); }
      else if (t?.external) el.setAttribute('href', t.external);
      else if (this.rules.classify(u).kind === 'external') el.setAttribute('href', u);
      else { // inside Moodle but not saved; action links with a sesskey are dropped entirely
        el.setAttribute('href', '#');
        const x = new URL(u); if (!hasSecret(x.href)) el.setAttribute('data-mo-online', x.href);
      }
    }
    const setAsset = (el, attr) => {
      const v = el.getAttribute(attr); if (!v || /^(data:|#)/.test(v)) return;
      const u = abs(v, base); if (!u || !/^http/.test(u)) return;
      jobs.push((async () => { const saved = this.resolve(u)?.path || await this.asset(u); if (saved || !hasSecret(u)) el.setAttribute(attr, saved ? relPath(from, saved) : u); else el.removeAttribute(attr); })());
    };
    $('img[src],input[type="image"][src]').forEach(e => setAsset(e, 'src'));
    $('video[poster]').forEach(e => setAsset(e, 'poster'));
    $('link[href]').forEach(e => { if (/stylesheet|icon/i.test(e.rel)) setAsset(e, 'href'); else e.remove(); });
    $('svg image[href],svg use[href]').forEach(e => setAsset(e, 'href'));
    $('[srcset]').forEach(e => { if (e.localName === 'source' && !e.closest('picture')) return; if (e.localName === 'source') e.remove(); else e.removeAttribute('srcset'); });
    for (const el of $('video[src],audio[src],source[src],track[src],embed[src],iframe[src],object[data]')) {
      const attr = el.localName === 'object' ? 'data' : 'src';
      const u = abs(el.getAttribute(attr), base); if (!u || !/^http/.test(u)) continue;
      const t = this.resolve(u);
      if (t?.path) el.setAttribute(attr, relPath(from, t.path));
      else if (/^(video|audio|source|track)$/.test(el.localName)) { if (hasSecret(u)) el.removeAttribute(attr); else el.setAttribute(attr, t?.external || u); }
      else el.replaceWith(...this.instead(doc, t?.external || u, ownTitle(el)));
    }
    for (const el of $('param[name="src"],param[name="movie"]')) el.remove();
    for (const f of $('iframe[srcdoc]')) jobs.push(this.rewrite(f.getAttribute('srcdoc'), base, from, false).then(h => f.setAttribute('srcdoc', h)));
    for (const f of $('form')) { f.removeAttribute('action'); }

    if (whole) clean(doc, relPath(from, 'index.html'), relPath(from, from));

    await Promise.all(jobs);
    const meta = doc.createElement('meta'); meta.setAttribute('charset', 'utf-8');
    $('meta[charset]').forEach(e => e.remove()); doc.head.prepend(meta);
    const csp = doc.createElement('meta'); csp.setAttribute('http-equiv', 'Content-Security-Policy'); csp.setAttribute('content', POLICY); meta.after(csp);
    if (whole) {
      const theme = doc.createElement('script'); theme.src = relPath(from, 'assets/theme.js'); csp.after(theme);
      const note = doc.createElement('p'); note.id = 'mo-note';
      note.textContent = t('copyNote', new Date().toLocaleDateString(chrome.i18n.getUILanguage(), { dateStyle: 'long' }));
      (doc.querySelector('#region-main') || doc.body).append(note);
    }
    const s = doc.createElement('script'); s.src = relPath(from, 'assets/offline.js'); s.setAttribute('data-search', relPath(from, this.index)); doc.body.append(s);
    return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
  }

  // ---------- Search in the copy ----------
  text(html) {
    const main = new DOMParser().parseFromString(html, 'text/html').querySelector('#region-main, [role="main"], main');
    if (!main) return '';
    main.querySelectorAll('script,style,noscript,template,nav,object,iframe,#mo-note,.accesshide,.sr-only,.visually-hidden,.activity-navigation,.modal').forEach(e => e.remove());
    main.querySelectorAll('p,div,li,td,th,h1,h2,h3,h4,h5,h6,br,option,button').forEach(e => e.after(' '));
    return main.textContent.replace(/\s+/g, ' ').trim().slice(0, 50000);
  }
  readText(rec) {
    this.reading.set(rec.path, this.read(async () => {
      if (this.stopped || this.partial) return;
      rec.text = await documentText(await (await this.handle(rec.path, false)).getFile(), rec.path);
    }).catch(() => {}).finally(() => this.reading.delete(rec.path)));
  }
  // What to call something that could not be saved
  nameOf(r) {
    const file = decode(new URL(r.key).pathname.split('/').pop());
    return r.title || (r.kind !== 'file' && this.cms.get(r.cmid)?.name) || file || r.key;
  }
  pageTitle(r) { return (/\/view\.php\?id=\d+$/.test(r.key) && this.cms.get(r.cmid)?.name) || (r.title || '').split(' | ')[0]; }
  // [title, path, section, text] of each page and file; \f separates the pages of a document
  texts() {
    const out = [];
    for (const r of this.recs.values()) {
      if (!r.path || r.alias) continue;
      if (r.path.startsWith('files/')) { const p = r.path.split('/'); out.push([p.pop(), r.path, p.slice(1).join(' / '), r.text || '']); continue; }
      out.push([this.pageTitle(r), r.path, this.sections.get(this.cms.get(r.cmid)?.section) || '', r.text || '']);
    }
    return out;
  }
  // The text of the whole course as an ordinary page, which offline.js reads in a frame: it is text and not a program.
  // Windows Defender took it for a trojan when it was a script
  searchPage() {
    const rows = this.texts().map(([title, path, section, text]) => `<article><h2><a href="${esc(relPath(this.index, path))}">${esc(title)}</a></h2><small>${esc(section)}</small>\n${text.split('\f').map(p => `<p>${esc(p)}</p>`).join('\n')}</article>`);
    return `<!DOCTYPE html>
<html lang="${chrome.i18n.getUILanguage()}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><meta name="color-scheme" content="light dark"><title>${esc(this.title)}</title></head>
<body id="mo-texts"><h1>${esc(this.title)}</h1>
${rows.join('\n')}
<script src="offline.js"></script></body></html>`;
  }

  // The folder is named after the course. One that exists is used only if it is empty or holds an earlier
  // export of this very course; anything else is left alone.
  async openFolder() {
    const name = safeName(this.title, 50), own = await readState(this.parent);
    if (own?.course === this.rules.courseUrl) { this.folder = this.parent.name; return this.settle(this.parent, own); } // the copy itself was chosen
    for (let n = 1; ; n++) {
      this.folder = n > 1 ? `${name} (${n})` : name;
      let dir, empty = true;
      try { dir = await this.parent.getDirectoryHandle(this.folder, { create: true }); }
      catch (e) { if (e.name === 'TypeMismatchError') continue; throw e; } // a file has that name
      const saved = await readState(dir);
      for await (const _ of dir.keys()) { empty = false; break; }
      if (!empty && saved?.course !== this.rules.courseUrl) continue;
      return this.settle(dir, saved);
    }
  }
  settle(dir, saved) {
    this.out = dir; this.last = saved?.complete ? saved : null; this.pending = saved?.pending || {}; this.prev = { ...saved?.files, ...this.pending };
    if (this.last) { this.since = saved.date; this.before = new Set(Object.values(saved.files || {}).map(f => f.path)); this.seen = saved.pages && new Set(saved.pages); }
    this.owners = new Map(Object.entries(this.prev).map(([key, f]) => [String(f.path).toLowerCase(), key]));
    // The text of the course goes to a file whose name cannot be guessed: a web page that someone uploaded to the
    // course keeps its scripts, and could otherwise open it in a frame and be given the grades
    this.written = INDEX.test(saved?.search) ? saved.search : null;
    this.index = this.written?.endsWith('.html') ? this.written : `assets/search-${crypto.randomUUID()}.html`;
    this.noted = Date.now();
    return this.saveState().catch(e => { if (!(e instanceof RefusedError)) throw e; }); // so that it is recognised even if this export is cut short
  }
  // Until an export ends, a complete one from before stands, and what this one brings is kept apart: the next
  // then still knows what is new
  async saveState() {
    if (this.stateless) throw this.stateless; // refused before
    const pages = () => [...new Set([...this.seen || [], ...[...this.recs.values()].filter(r => r.path && !r.path.startsWith('files/')).map(r => r.key)])];
    const now = this.last && !this.finished ? { date: this.last.date, complete: true, pages: this.last.pages, files: this.last.files, pending: { ...this.pending, ...this.files } }
      : { date: new Date().toISOString(), complete: !!this.finished, pages: pages(), files: { ...this.prev, ...this.files } };
    try { await this.write(STATE, JSON.stringify({ course: this.rules.courseUrl, title: this.title, search: this.written || undefined, ...now })); }
    catch (e) { if (e instanceof RefusedError) this.stateless = e; throw e; }
  }

  // ---------- Main ----------
  async run() {
    const { ui } = this;
    const me = await chrome.tabs.getCurrent();
    const closed = id => { if (this.tabs.includes(id)) this.stop(t('tabClosed')); };
    chrome.tabs.onRemoved.addListener(closed);
    try {
      await this.guard([me.id], ['xmlhttprequest']);
      await this.ensureSession();
      for (let i = 0; i < 3; i++) {
        const t = await chrome.tabs.create({ url: 'about:blank', active: false, windowId: me?.windowId });
        this.tabs.push(t.id); await chrome.tabs.update(t.id, { autoDiscardable: false, muted: true });
      }
      // Out of the way: folded into a group of their own
      try {
        this.group = await chrome.tabs.group({ tabIds: this.tabs, createProperties: { windowId: me?.windowId } });
        await chrome.tabGroups.update(this.group, { title: t('saving'), color: 'orange', collapsed: this.rules.root.startsWith('https:') || /^http:\/\/(localhost|127\.)/.test(this.rules.root) }); // locks need a secure page
      } catch { /* the user is dragging a tab */ }
      // Just opening a page can make Moodle save which panels are open, or an H5P activity report on the user. Not from these tabs
      await this.guard(this.tabs, ['main_frame', 'sub_frame'], [{ type: 'block', requestMethods: ['post', 'put', 'patch', 'delete'], resourceTypes: ['xmlhttprequest', 'ping'], regexFilter: '/lib/ajax/service\\.php\\?.*info=[^&]*(user_preference|xapi)|/api/rest/' }]);
      chrome.power?.requestKeepAwake('system');

      // The course page comes first: its name and sections are needed to sort the files
      const first = { key: this.rules.courseUrl, kind: 'page', status: 'queued' };
      this.recs.set(first.key, first);
      await this.doPage(first, this.tabs[0]); first.status = 'done';
      const cd = new DOMParser().parseFromString(first.html || '', 'text/html');
      const h1 = cd.querySelector('.page-header-headings h1, #page-header h1, h1')?.textContent.replace(/\s+/g, ' ').trim();
      this.title = h1 || first.title;
      await this.openFolder();
      ui.title(this.title);
      this.add(`${this.rules.root}/grade/report/user/index.php?id=${this.rules.course}`);
      try { await this.drain(); }
      catch (e) { // stopped: leave a copy that works with what there is, unless a complete one from before is already there
        if (!(e instanceof StopError) || this.last) throw e;
        this.finishEarly();
        for (const r of [...this.queue, ...this.later]) this.report.failed.push([this.cms.get(r.cmid)?.name || r.key, r.key, t('notReached')]);
      }

      await this.own('assets/offline.js', await viewerScript(t('copySearch')), t('lostMenus'));
      await this.own('assets/theme.js', await (await fetch(chrome.runtime.getURL('theme-copy.js'))).text(), t('lostTheme'));
      const documents = this.reading.size, share = documents ? .4 : 0; ui.preparing(0);
      while (this.reading.size) { // documents take longer to read than to download
        const [[, done]] = this.reading; ui.preparing(share * (1 - this.reading.size / documents) || .001);
        try { this.check(); await this.orStop(done); }
        catch (e) { if (!(e instanceof StopError) || this.last) throw e; this.finishEarly(); break; } // everything is saved, only the search is not
      }
      this.taken.add('assets/offline.js'); this.taken.add('assets/theme.js'); this.taken.add(this.index);
      await chrome.tabs.remove(this.tabs.splice(0)).catch(() => {}); // everything has been read
      const pages = [...this.recs.values()].filter(r => r.html);
      try { await this.writePages(pages, share); }
      catch (e) { // stopped: the pages are here, so finish them without what is still missing around them
        if (!(e instanceof StopError)) throw e;
        this.hurry = true; this.finishEarly();
        this.report.failed.push([t('asset'), '', t('notReached')]);
        await this.writePages(pages, share);
      }
      if (this.seen) for (const r of pages) if (r.path && !this.seen.has(r.key)) this.report.fresh.push([this.pageTitle(r), r.path, false, this.sectionOf(r)]);
      if (Object.keys(this.prev).length && !this.written) await this.remove('report.html'); // of versions before 1.13.1
      this.written = await this.own(this.index, this.searchPage(), t('lostSearch')) ? this.index : null;
      const texts = []; // of earlier exports, or this one's from before if the new one could not be saved
      try { for await (const name of (await this.getDir('assets')).keys()) if (INDEXES.test(name) && 'assets/' + name !== this.written) texts.push('assets/' + name); } catch { /* nothing was saved there */ }
      for (const path of texts) await this.remove(path);
      this.finished = !this.partial;
      await this.saveState().catch(e => { this.report.lost.push([STATE, e.message, t('lostState')]); });
      this.noted = Infinity; // nothing more to note down
      return { partial: this.partial, folder: this.folder, since: this.since, fresh: this.report.fresh.length, failed: this.report.failed.length, skipped: this.report.skipped.length, external: this.report.external.size };
    } finally {
      chrome.tabs.onRemoved.removeListener(closed);
      if (this.out && this.noted < Infinity) await this.saveState().catch(() => {});
      this.stopped = true;
      chrome.power?.releaseKeepAwake();
      await chrome.tabs.remove(this.tabs.splice(0)).catch(() => {});
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: this.guards }).catch(() => {});
    }
  }
  // Has the browser refuse, in these tabs, every activity that must not be opened. more: other rules
  async guard(tabIds, resourceTypes, more = []) {
    const { block, allow } = this.rules.filters(this.interactive), from = 1 + Math.floor(Math.random() * 2 ** 30);
    const rules = [...block.map(urlFilter => ({ type: 'block', priority: 1, urlFilter, resourceTypes })), ...allow.map(urlFilter => ({ type: 'allow', priority: 2, urlFilter, resourceTypes })), ...more];
    const old = (await chrome.declarativeNetRequest.getSessionRules()).filter(r => r.condition.tabIds?.some(id => tabIds.includes(id))).map(r => r.id); // of an export cut short
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: old, addRules: rules.map(({ type, priority = 3, ...condition }, i) => ({ id: from + i, priority, action: { type }, condition: { tabIds, ...condition } })) });
    this.guards.push(...rules.map((_, i) => from + i));
  }
  async writePages(pages, share) { // share: how much of the preparation is already done
    const ready = part => this.ui.preparing(share + (1 - share) * part);
    const slot = limiter(6), jobs = pages.filter(r => r.html).map(rec => slot(async () => {
      this.check();
      let html = rec.html; // the search finds what is in the copy, not the buttons and menus left out of it
      try { html = await this.rewrite(rec.html, rec.url, rec.path); await this.write(rec.path, html); }
      catch (e) { // one page that cannot be written does not cost the others
        if (e instanceof StopError || e instanceof DiskError) throw e;
        this.check(); this.report.failed.push([rec.title, rec.key, e.message]); rec.path = null;
      }
      rec.text = this.text(html); rec.html = null;
      ready(pages.filter(r => !r.html).length / pages.length);
    }));
    try {
      await Promise.all(jobs);
      for (const s of this.sheets) await (this.hurry ? s.done.catch(() => (s.done = s.run())) : s.done); // one can bring in others
    } catch (e) { this.stopped = true; this.halt.abort(e); await Promise.allSettled([...jobs, ...this.sheets.map(s => s.done)]); throw e; }
  }
}

// The script of the saved pages, with its messages. search: the name of its search box
export const viewerText = search => ({ missing: t('copyMissing'), online: t('copyOnline'), disabled: t('copyDisabled'), search, nothing: t('copyNothing'), lost: t('copyNoSearch'), page: t('copyPage', '#'), theme: t('theme') });
const viewerScript = async search => `window.moText = ${JSON.stringify(viewerText(search))};\n` + await (await fetch(chrome.runtime.getURL('offline.js'))).text();

// The look of the list of courses. A checkbox swaps light and dark, so that it needs no script
function pageStyle() {
  const saved = localStorage.theme, other = { light: 'dark', dark: 'light' };
  const scheme = saved ? `:root{color-scheme:${saved}}:root:has(#theme:checked){color-scheme:${other[saved]}}`
    : ':root{color-scheme:light dark}:root:has(#theme:checked){color-scheme:dark}@media(prefers-color-scheme:dark){:root:has(#theme:checked){color-scheme:light}}';
  return `${scheme}:root{--bg:light-dark(#fbfaf8,#191817);--fg:light-dark(#23211f,#f1eeea);--dim:light-dark(#77716a,#a19a91);--line:light-dark(#e2ded8,#35322f);--hot:light-dark(#e8710a,#ff9838);--ok:light-dark(#2f8f5b,#5cc48c);--bad:light-dark(#cc3d2e,#ff7a69)}body{margin:0 auto;padding:10vh 24px 48px;max-width:720px;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,"PingFang SC","Microsoft YaHei",sans-serif}h1{margin:0 0 32px;font-size:26px;overflow-wrap:anywhere}header h1{margin:0}ul{margin:0;padding:0;list-style:none}a{color:inherit;text-decoration:none}a:hover{color:var(--hot)}.open{color:var(--hot)}#theme{position:fixed;top:20px;right:20px;width:22px;height:22px;margin:0;appearance:none;cursor:pointer;border:1.6px solid var(--dim);border-radius:50%;background:linear-gradient(90deg,transparent 50%,var(--dim) 50%)}#theme:focus-visible{outline:2px solid var(--hot);outline-offset:3px}@media print{#theme{display:none}}`;
}
const themeSwitch = () => `<input type="checkbox" id="theme" title="${t('theme')}" aria-label="${t('theme')}">`;

// A page that lists every course exported to the folder, once there are several. A file of that name that
// the exporter did not write is left alone. => { page: its name or null, courses: what the folder holds, lost: why it could not be saved }
export async function writeLibrary(dir) {
  const rows = [], courses = [];
  for await (const [name, h] of dir) {
    if (h.kind !== 'directory') continue;
    try {
      const d = await readState(h);
      await h.getFileHandle('index.html');
      rows.push([d.title || name, name, d.date, d.search || 'assets/search.js']);
      const u = new URL(d.course); courses.push({ root: u.href.slice(0, u.href.lastIndexOf('/course/view.php')), id: u.searchParams.get('id'), name: d.title || name, date: d.date });
    } catch { /* not an exported course */ }
  }
  if (rows.length < 2) return { page: null, courses };
  try { if (!(await (await (await dir.getFileHandle(LIBRARY)).getFile()).text()).includes(MARK)) return { page: null, courses }; } catch { /* does not exist yet */ }
  const lang = chrome.i18n.getUILanguage();
  rows.sort((a, b) => a[0].localeCompare(b[0], lang));
  const page = `<!DOCTYPE html><html lang="${lang}"><meta charset="utf-8">${MARK}<meta name="viewport" content="width=device-width"><title>${t('libraryTitle')}</title><style>${pageStyle()}li a{display:flex;gap:24px;justify-content:space-between;align-items:baseline;padding:16px 4px;border-bottom:1px solid var(--line);overflow-wrap:anywhere}time{flex:none;color:var(--dim);font-size:13px}</style>
${themeSwitch()}<h1>${t('libraryTitle')}</h1><ul>${rows.map(([title, folder, date]) => `<li><a href="${encodeURIComponent(folder)}/index.html">${esc(title)}<time>${esc(new Date(date).toLocaleDateString(lang))}</time></a></li>`).join('')}</ul>
<script>window.moCourses = ${JSON.stringify(rows.map(([title, folder, , search]) => [folder, title, search])).replace(/</g, '\\u003c')};
${await viewerScript(t('copySearchAll'))}</script></html>`;
  let h;
  try { h = await dir.getFileHandle(LIBRARY, { create: true }); const w = await h.createWritable(); await w.write(page); await w.close(); }
  catch (e) { // an empty one left behind would pass for a file of the user
    if (h && await h.getFile().then(f => !f.size, () => false)) await dir.removeEntry(LIBRARY).catch(() => {});
    return { page: null, courses, lost: e.name === 'AbortError' ? t('blocked') : e.message };
  }
  return { page: LIBRARY, courses };
}
