import { t } from '../i18n.js';
import { POLICY, abs, withoutHash } from './common.js';
import { clean } from './clean.js';
import { hasSecret, relPath, youtubePageUrl } from './rules.js';

const ownTitle = el => /^((youtube )?video player)?$/i.test(el.title.trim()) ? '' : el.title.trim(); // title of an embedded video, unless it is the player's default

// The address that the element opens in a new window when clicked
export const popupUrl = el => { const m = (el.getAttribute('onclick') || '').match(/window\.open\(\s*['"]([^'"]+)['"]/); return m && m[1].replace(/\\\//g, '/'); };

// Turns a captured page into one that works offline
export class Rewriter {
  // resolve(url) => { path } if it is in the copy, { external } if it leads to another site, or null. index(): path of the search index
  /** @param {Pick<ExportParts, 'rules' | 'assets'> & { resolve: (url: string) => { path?: string, external?: string } | null; index: () => string }} options */
  constructor({ rules, assets, resolve, index }) { this.rules = rules; this.assets = assets; this.resolve = resolve; this.index = index; }

  // A link that replaces a frame whose content is not available offline
  replacementLink(doc, url, title) {
    const own = this.rules.classify(url).kind !== 'external';
    if (own && (hasSecret(url) || !/\/pluginfile\.php\/|\/mod\/\w+\/view\.php/.test(url))) return [];
    const u = new URL(url);
    const a = doc.createElement('a'), host = doc.createElement('small');
    if (own) { a.setAttribute('href', '#'); a.setAttribute('data-mo-online', url); }
    else { a.setAttribute('href', youtubePageUrl(url)); a.setAttribute('rel', 'noreferrer'); }
    a.className = 'mo-embed'; host.textContent = u.hostname.replace(/^www\./, '');
    a.append(...[title, host].filter(Boolean));
    return [a];
  }
  // from: the path of the page in the copy. whole: a full page rather than content embedded in one
  async rewrite(html, base, from, whole = true) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    base = doc.documentElement.dataset.moBase || base;
    doc.documentElement.removeAttribute('data-mo-base');
    const $ = s => [...doc.querySelectorAll(s)];
    const jobs = [];

    $('script,noscript,template,base,link[rel~="preload"],link[rel~="prefetch"],link[rel~="modulepreload"],link[rel~="preconnect"],link[rel~="dns-prefetch"],link[rel~="manifest"],meta[http-equiv],input[name="sesskey"],input[name="logintoken"],.toast-wrapper').forEach(e => e.remove());
    // Replace the video.js player with the browser's own
    for (const box of $('div.video-js')) {
      const v = box.querySelector('video,audio');
      if (!v) { // a YouTube video
        let u = box.querySelector('iframe')?.src; try { u = JSON.parse(box.dataset.setupLazy || box.dataset.setup).sources[0].src; } catch { /* use the address of its frame */ }
        const f = doc.createElement('iframe'); f.setAttribute('src', u || ''); f.title = box.title; box.replaceWith(f); continue;
      }
      const n = doc.createElement(box.classList.contains('vjs-audio') ? 'audio' : 'video');
      if (v.getAttribute('src') && !v.getAttribute('src').startsWith('blob:')) n.setAttribute('src', v.getAttribute('src'));
      if (v.getAttribute('poster')) n.setAttribute('poster', v.getAttribute('poster'));
      n.append(...v.querySelectorAll('source,track')); box.replaceWith(n);
    }
    for (const v of $('video,audio')) { v.setAttribute('controls', ''); v.removeAttribute('autoplay'); v.removeAttribute('class'); v.removeAttribute('data-setup-lazy'); if (v.localName === 'video') v.style.maxWidth = '100%'; }

    for (const el of $('[onclick]')) { const w = popupUrl(el); if (w && el.localName === 'a') { const u = abs(w, base); if (this.resolve(u)) el.setAttribute('href', u); } }
    for (const el of $('a[target],area[target]')) if (/^_?(blank|new)$/i.test(el.getAttribute('target'))) el.removeAttribute('target'); // links open in the same tab, unless the user asks for a new one
    for (const el of $('*')) {
      for (const a of [...el.attributes]) if (/^on/i.test(a.name) || a.name === 'integrity' || a.name === 'crossorigin' || a.name === 'nonce' || (a.name !== 'href' && a.name !== 'srcdoc' && /sesskey/i.test(a.value))) el.removeAttribute(a.name);
      const st = el.getAttribute('style');
      if (st && /url\(/i.test(st)) jobs.push(this.assets.css(st, base, from).then(v => el.setAttribute('style', v)));
    }
    for (const el of $('style')) if (/url\(|@import/i.test(el.textContent)) jobs.push(this.assets.css(el.textContent, base, from).then(v => { el.textContent = v; }));

    for (const el of $('a[href],area[href]')) {
      const raw = el.getAttribute('href');
      if (!raw || /^(#|mailto:|tel:|data:)/i.test(raw)) continue;
      const u = abs(raw, base);
      if (!u || /^(javascript|blob):/i.test(u)) { el.setAttribute('href', '#'); continue; }
      const hash = u.includes('#') ? u.slice(u.indexOf('#')) : '';
      if (hash && withoutHash(u) === withoutHash(base)) { el.setAttribute('href', hash); continue; }
      const t = this.resolve(u);
      if (t?.path) { el.setAttribute('href', relPath(from, t.path) + hash); el.removeAttribute('download'); }
      else if (t?.external) el.setAttribute('href', t.external);
      else if (this.rules.classify(u).kind === 'external') el.setAttribute('href', u);
      else { // in Moodle but not saved; action links with a sesskey are removed
        el.setAttribute('href', '#');
        const x = new URL(u); if (!hasSecret(x.href)) el.setAttribute('data-mo-online', x.href);
      }
    }
    const setAsset = (el, attr) => {
      const v = el.getAttribute(attr); if (!v || /^(data:|#)/.test(v)) return;
      const u = abs(v, base); if (!u || !/^http/.test(u)) return;
      jobs.push((async () => { const saved = this.resolve(u)?.path || await this.assets.save(u); if (saved || !hasSecret(u)) el.setAttribute(attr, saved ? relPath(from, saved) : u); else el.removeAttribute(attr); })());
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
      else el.replaceWith(...this.replacementLink(doc, t?.external || u, ownTitle(el)));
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
      note.textContent = t('copyNote', new Date().toLocaleDateString(t('lang'), { dateStyle: 'long' }));
      (doc.querySelector('#region-main') || doc.body).append(note);
    }
    const s = doc.createElement('script'); s.src = relPath(from, 'assets/offline.js'); s.setAttribute('data-search', relPath(from, this.index())); doc.body.append(s);
    return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
  }
}
