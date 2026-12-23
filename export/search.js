import { t } from '../i18n.js';
import { POLICY, esc, limiter } from './common.js';
import { relPath } from './rules.js';
import { documentText } from './texts.js';

export const INDEX = /^assets\/search-[\w-]+\.(js|html)$/, INDEXES = /^search(-[\da-f-]{36})?\.(js|html)$/;

// The text of a page, without its buttons and menus
export function pageText(html) {
  const main = new DOMParser().parseFromString(html, 'text/html').querySelector('#region-main, [role="main"], main');
  if (!main) return '';
  main.querySelectorAll('script,style,noscript,template,nav,object,iframe,#mo-note,.accesshide,.sr-only,.visually-hidden,.activity-navigation,.modal').forEach(e => e.remove());
  main.querySelectorAll('p,div,li,td,th,h1,h2,h3,h4,h5,h6,br,option,button').forEach(e => e.after(' '));
  return main.textContent.replace(/\s+/g, ' ').trim().slice(0, 50000);
}

// Reads the text of saved documents while the export continues
export class DocumentReader {
  pending = new Map(); // path -> Promise
  limit = limiter(2);
  // idle(): whether to skip the remaining documents because the export was stopped
  /** @param {Pick<ExportParts, 'disk'> & { idle: () => boolean }} options */
  constructor({ disk, idle }) { this.disk = disk; this.idle = idle; }

  /** @param {Rec} rec */
  read(rec) {
    this.pending.set(rec.path, this.limit(async () => {
      if (this.idle()) return;
      rec.text = await documentText(await (await this.disk.handle(rec.path, false)).getFile(), rec.path);
    }).catch(() => {}).finally(() => this.pending.delete(rec.path)));
  }
}

// The text of the whole course as a regular page, which offline.js reads in a frame. It is not a script because
// Windows Defender flagged that as a trojan. rows: [title, path, section, text]; \f separates the pages of a document
export function searchPage({ title, index, rows }) {
  const articles = rows.map(([name, path, section, text]) => `<article><h2><a href="${esc(relPath(index, path))}">${esc(name)}</a></h2><small>${esc(section)}</small>\n${text.split('\f').map(p => `<p>${esc(p)}</p>`).join('\n')}</article>`);
  return `<!DOCTYPE html>
<html lang="${t('lang')}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><meta name="color-scheme" content="light dark"><title>${esc(title)}</title></head>
<body id="mo-texts"><h1>${esc(title)}</h1>
${articles.join('\n')}
<script src="offline.js"></script></body></html>`;
}
