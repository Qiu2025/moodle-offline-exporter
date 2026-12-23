import { t } from '../i18n.js';
import { DiskError, SAVE_INTERVAL, REVISION, BlockedError, STALL_TIMEOUT, SkipError, StopError, abs, normaliseEtag, isHtml, limiter } from './common.js';
import { headerName, parsePluginfile, safeName } from './rules.js';

// Downloads the files of the course, or reuses those that an earlier export saved
export class Downloader {
  activityDirs = new Map(); // course module id -> folder
  limit = limiter(4);
  // add(url, context): queues a page or file. maxBytes: larger files are skipped, unless it is 0
  /** @param {Pick<ExportParts, 'net' | 'disk' | 'state' | 'outline' | 'reader' | 'report' | 'count' | 'ui'> & { add: (url: string, context: Partial<Rec>) => string | null; maxBytes: number }} options */
  constructor({ net, disk, state, outline, reader, report, count, ui, add, maxBytes }) {
    this.net = net; this.disk = disk; this.state = state; this.outline = outline; this.reader = reader;
    this.report = report; this.count = count; this.ui = ui; this.add = add; this.maxBytes = maxBytes;
  }

  /** @param {Rec} rec */
  async download(rec) {
    const old = this.state.previousFiles[rec.key], kept = old && await this.state.isReusable(old);
    if (kept && (rec.source || REVISION.test(rec.key))) return this.reuse(rec, old);
    if (rec.source) return this.downloadExternal(rec);
    for (let i = 0; ; i++) {
      try {
        const r = await this.net.get(rec.key, STALL_TIMEOUT, kept && old.etag ? { 'if-none-match': `"${normaliseEtag(old.etag)}"` } : {}); // in Moodle, the ETag is a hash of the content
        const same = old?.etag ? normaliseEtag(r.headers.get('etag')) === normaliseEtag(old.etag) : +r.headers.get('content-length') === old?.size;
        if (kept && (r.status === 304 || same)) { r.body?.cancel(); return this.reuse(rec, old, r.headers.get('etag')); }
        return await this.save(rec, r);
      } catch (e) { // the connection was lost: download the file again
        if (kept && e.gone) return this.reuse(rec, old); // the teacher removed it, but it is still in the copy
        if (e instanceof StopError || e instanceof SkipError || e instanceof DiskError || e.fatal || i >= 2) throw e;
        await this.net.ensureSession();
      }
    }
  }
  // A public file on another site
  /** @param {Rec} rec */
  async downloadExternal(rec) {
    try {
      const r = await this.net.get(rec.source);
      if (isHtml(r.headers.get('content-type'))) { r.body?.cancel(); throw new Error('a page'); } // a login or error page
      await this.save(rec, r);
    } catch (e) {
      if (e instanceof StopError || e instanceof SkipError || e instanceof DiskError || e instanceof BlockedError) throw e;
      if (e instanceof TypeError && !navigator.onLine) await this.net.ensureSession();
      rec.status = 'skipped'; this.report.skipped.push([rec.where || '', rec.key, t('notPublic')]);
    }
  }
  /** @param {Rec} rec @param {SavedFile} old @param {string} [etag] */
  reuse(rec, old, etag) {
    this.disk.usedPaths.add(old.path.toLowerCase()); rec.path = old.path; this.state.files[rec.key] = etag ? { ...old, etag } : old;
    this.count.files++; this.count.reused++; this.reader.read(rec);
    if (this.state.addedByInterruptedExport(rec.key)) this.reportNew(rec);
  }

  // The name of the section, for the list of new files
  /** @param {Rec} rec */
  sectionOf(rec) { return (rec.path.match(/^files\/\d+ - ([^/]+)\//)?.[1] || this.outline.sections.get(rec.section) || '').replace(/^\d+ - /, ''); }
  /** @param {Rec} rec */
  reportNew(rec) { if (this.state.since && !rec.pack) this.report.fresh.push([rec.path.split('/').pop(), rec.path, this.state.previousPaths.has(rec.path), this.sectionOf(rec)]); }

  // Where to save a file. html: it is a web page
  /** @param {Rec} rec @param {boolean} html */
  choosePath(rec, html) {
    const p = rec.source ? { dirs: [], name: rec.title } : parsePluginfile(rec.key);
    const cm = this.outline.cms.get(rec.cmid);
    let sec = cm?.section || rec.section;
    if (p.component === 'course' && p.area === 'section' && this.outline.sections.has(p.item)) sec = p.item;
    const top = 'files/' + (this.outline.sections.get(sec) || 'Other');
    const dirs = p.dirs.map(d => safeName(d, 32));
    if (!cm || rec.label || (p.component === 'mod_resource' && !html && !rec.pack)) return this.disk.uniquePath([top, ...dirs, safeName(p.name, 64)].join('/'), rec.key);
    if (!this.activityDirs.has(rec.cmid)) this.activityDirs.set(rec.cmid, this.disk.uniquePath(`${top}/${safeName(cm.name, 32)}`));
    return this.disk.uniquePath([this.activityDirs.get(rec.cmid), ...dirs, safeName(p.name, 64)].join('/'), rec.key);
  }
  // A file linked from its own activity takes the name of the activity
  /** @param {Rec} rec @param {Response} r */
  externalName(rec, r) {
    let own = headerName(r.headers.get('content-disposition'));
    if (!own) try { own = decodeURIComponent(new URL(rec.key).pathname.split('/').pop()); } catch { own = 'file'; }
    const ext = own.match(/\.\w{1,8}$/)?.[0] || '';
    return rec.label ? rec.label + (rec.label.toLowerCase().endsWith(ext.toLowerCase()) ? '' : ext) : own;
  }
  /** @param {Rec} rec @param {Response} r */
  async save(rec, r) {
    const size = +r.headers.get('content-length') || 0;
    const name = rec.title = rec.source ? this.externalName(rec, r) : parsePluginfile(r.url.includes('/pluginfile.php') ? r.url : rec.key).name;
    if (this.maxBytes && size > this.maxBytes) { r.body?.cancel(); throw new SkipError(t('tooLarge', (size / 1048576).toFixed(0))); }
    // The server may not send the size, or send the compressed size, so the limit also applies while downloading
    let n = 0;
    const track = chunk => { n += chunk.byteLength; if (this.maxBytes && n > this.maxBytes) throw new SkipError(t('overLimit')); };
    const html = isHtml(r.headers.get('content-type')) || /\.x?html?$/i.test(name);
    const old = this.state.previousFiles[rec.key];
    if (rec.main && old && await this.state.isReusable(old)) { r.body?.cancel(); return this.reuse(rec, old); }
    let path = rec.dest ??= this.choosePath(rec, html), same = false;
    if (html || /\.css$/i.test(name)) { // an uploaded website: keep its folder structure and follow its references to other files
      const buf = await this.net.bytes(r, track); const text = new TextDecoder().decode(buf);
      same = !!old && await this.disk.hasContent(path, buf);
      if (!same) { await this.disk.write(path, buf); this.count.bytes += buf.byteLength; }
      const refs = html
        ? [...new DOMParser().parseFromString(text, 'text/html').querySelectorAll('[src],[href],[data],[poster]')].map(e => e.getAttribute('src') || e.getAttribute('href') || e.getAttribute('data') || e.getAttribute('poster'))
        : [...text.matchAll(/url\(\s*['"]?([^'")]+)/g)].map(m => m[1]);
      const [host, tail = ''] = rec.key.split('/pluginfile.php/');
      const pack = `${host}/pluginfile.php/${tail.split('/').slice(0, 3).join('/')}/`; // the same file area of the same activity
      for (const x of refs) { const u = x && abs(x, rec.key); if (u && u.startsWith(pack)) this.add(u, { cmid: rec.cmid, section: rec.section, pack: true }); }
      this.state.files[rec.key] = { path, size: buf.byteLength, html: true };
    } else {
      await this.limit(() => this.disk.attempt(async () => {
        const w = await this.disk.open(path).catch(e => { if (e instanceof BlockedError) throw e; // Windows does not allow paths longer than 260 characters: try a shorter one
          const [top, section, ...rest] = path.split('/');
          path = rec.dest = this.disk.uniquePath([top, safeName(section, 12), safeName(rest.at(-1) || section, 32)].join('/'), rec.key); return this.disk.open(path);
        });
        await this.net.watch(r, c => { this.count.bytes += c.byteLength; track(c); }).pipeTo(w, { preventClose: true });
        if (size && n !== size && !r.headers.get('content-encoding')) { await w.abort(); throw new Error(t('incomplete')); }
        await this.disk.close(w);
      })).catch(async e => { this.count.bytes -= n; if (e instanceof BlockedError || e instanceof SkipError) await this.disk.removeIfEmpty(path); throw e; });
      this.state.files[rec.key] = { path, size: n, etag: r.headers.get('etag') || undefined };
    }
    rec.path = path; this.count.files++; if (same) this.count.reused++; this.reader.read(rec);
    if (!same || this.state.addedByInterruptedExport(rec.key)) this.reportNew(rec);
    if (Date.now() - this.state.lastSaved > SAVE_INTERVAL) { this.state.lastSaved = Date.now(); this.state.save().catch(() => {}); } // in case the browser is closed during the export
    this.ui.log(path.split('/').pop(), 'i-file');
  }
}
