import { t } from '../i18n.js';
import { DiskError, EXTERNAL_TIMEOUT, BlockedError, STALL_TIMEOUT, StopError, abs, isHtml, limiter, withoutHash } from './common.js';
import { decode, hasSecret, relPath, safeName } from './rules.js';

const EXT = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/svg+xml': '.svg', 'image/webp': '.webp',
  'image/x-icon': '.ico', 'image/vnd.microsoft.icon': '.ico', 'text/css': '.css',
};

// Replaces every address in a stylesheet with the result of swap(address); null leaves it unchanged
export async function swapUrls(text, swap) {
  const re = /@import\s+(?:url\(\s*)?(['"]?)([^'")\s;]+)\1\s*\)?|url\(\s*(?:"([^"]*)"|'([^']*)'|([^'")\s]*))\s*\)/g;
  const jobs = [];
  text.replace(re, (m, _q, imp, a, b, c) => { jobs.push(swap(imp || a || b || c || '')); return m; });
  const out = await Promise.all(jobs); let i = 0;
  return text.replace(re, (m, _q, imp) => { const v = out[i++]; if (v === null) return m; return imp ? `@import url("${v}")` : `url("${v}")`; });
}

// The images, icons and stylesheets that pages use
export class Assets {
  /** @type {Map<string, Promise<string | null>>} */
  saved = new Map();        // url -> Promise of its path, or of null if it could not be saved
  /** @type {{ run: () => Promise<void>, done: Promise<void> }[]} */
  sheets = [];              // stylesheets being completed: { run, done }
  /** @type {Map<string, Promise<string>>} */
  fonts = new Map();        // url -> Promise of its data: address
  unresponsive = new Set(); // other sites that do not respond
  skipDownloads = false;    // the export was stopped while pages were being written: request nothing else
  limit = limiter(6);
  /** @param {Pick<ExportParts, 'rules' | 'net' | 'disk' | 'ui' | 'report'>} options */
  constructor({ rules, net, disk, ui, report }) { this.rules = rules; this.net = net; this.disk = disk; this.ui = ui; this.report = report; }

  // => the path of the file, or null. quiet: do not report it if it fails, for decorative images in stylesheets, some of
  // which are missing in Moodle itself
  save(url, quiet) {
    url = withoutHash(url);
    if (this.skipDownloads) return Promise.resolve(this.saved.get(url)).catch(() => null);
    if (!this.saved.has(url)) {
      this.saved.set(url, this.download(url).catch(e => {
        if (e instanceof StopError || e instanceof DiskError) throw e;
        if (!quiet || e instanceof BlockedError) this.report.failed.push([t('asset'), hasSecret(url) ? url.replace(/\.php.*/i, '.php') : url, e.message]);
        return null;
      }));
    }
    return this.saved.get(url);
  }
  async download(url) {
    if (!this.rules.isAsset(url)) throw new Error(t('notAsset'));
    const { host } = new URL(url), own = url.startsWith(this.rules.root + '/');
    const { type, buf } = await this.limit(async () => {
      if (this.unresponsive.has(host)) throw new Error(t('stalled')); // it did not respond to an earlier request either
      const slow = setTimeout(() => this.ui.log(t('waiting', host)), 5000);
      try { const r = await this.net.get(url, own ? STALL_TIMEOUT : EXTERNAL_TIMEOUT); return { type: (r.headers.get('content-type') || '').split(';')[0], buf: await this.net.bytes(r) }; }
      catch (e) { if (!own && e.stalled) this.unresponsive.add(host); throw e; }
      finally { clearTimeout(slow); }
    });
    if (isHtml(type)) throw new Error(t('notAsset'));
    let name = safeName(decode(new URL(url).pathname.split('/').pop() || 'x'), 50);
    const ext = EXT[type]; if (ext && !(ext === '.jpg' && /\.jpe?g$/i.test(name)) && !name.toLowerCase().endsWith(ext)) name += ext;
    const path = this.disk.uniquePath('assets/' + name);
    // Stylesheets are completed later, since two that import each other would deadlock
    if (type === 'text/css') {
      const run = () => this.css(new TextDecoder().decode(buf), url, path).then(text => this.disk.write(path, text)).catch(e => { if (e instanceof StopError || e instanceof DiskError) throw e; this.report.failed.push([t('asset'), url, e.message]); });
      const sheet = { run, done: run() }; sheet.done.catch(() => {}); this.sheets.push(sheet);
    } else await this.disk.write(path, buf);
    return path;
  }
  // Rewrites the addresses in CSS. Fonts are embedded, because Firefox does not let a file:// page load one from a parent folder
  async css(text, base, from) {
    return swapUrls(text, ref => this.cssRef(ref, base, from));
  }
  async cssRef(ref, base, from) {
    if (!ref || /^(data:|#|about:|blob:)/.test(ref)) return null;
    const u = abs(ref, base); if (!u) return null;
    const original = hasSecret(u) ? 'data:,' : u; // used if the file cannot be saved
    if (this.rules.isAsset(u) && /\/font\.php\/|\.(woff2?|ttf|otf|eot)(\?|#|$)/i.test(u)) {
      if (/\.(eot|svg)(\?|#|$)/i.test(u)) return 'data:,';
      const k = withoutHash(u);
      if (this.skipDownloads) return (this.fonts.get(k) || Promise.resolve(original)).catch(() => original);
      if (!this.fonts.has(k)) this.fonts.set(k, this.limit(async () => {
        const r = await this.net.get(k); const blob = new Blob([await this.net.bytes(r)], { type: r.headers.get('content-type') || '' });
        return new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(blob); });
      }).catch(e => { if (e instanceof StopError) throw e; return original; }));
      return this.fonts.get(k);
    }
    const p = await this.save(u, true);
    return p ? relPath(from, p) : original;
  }
  // Waits for all stylesheets, including those added along the way
  async finish() { for (const s of this.sheets) await (this.skipDownloads ? s.done.catch(() => (s.done = s.run())) : s.done); }
  settled() { return Promise.allSettled(this.sheets.map(s => s.done)); }
}
