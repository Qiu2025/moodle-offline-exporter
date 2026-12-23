import { t } from '../i18n.js';
import { esc } from './common.js';
import { LIBRARY, readState } from './state.js';

const MARK = '<meta name="generator" content="Moodle Offline Exporter">';

// The script for the saved pages, with its messages. search: label of the search box
export const viewerText = search => ({ missing: t('copyMissing'), online: t('copyOnline'), disabled: t('copyDisabled'), search, nothing: t('copyNothing'), lost: t('copyNoSearch'), page: t('copyPage', '#'), theme: t('theme') });
export const viewerScript = async search => `window.moText = ${JSON.stringify(viewerText(search))};\n` + await (await fetch(chrome.runtime.getURL('offline.js'))).text();

// CSS for the course list. A checkbox toggles light and dark mode, so that no script is needed
function pageStyle() {
  const saved = localStorage.theme, other = { light: 'dark', dark: 'light' };
  const scheme = saved ? `:root{color-scheme:${saved}}:root:has(#theme:checked){color-scheme:${other[saved]}}`
    : ':root{color-scheme:light dark}:root:has(#theme:checked){color-scheme:dark}@media(prefers-color-scheme:dark){:root:has(#theme:checked){color-scheme:light}}';
  return `${scheme}:root{--bg:light-dark(#fbfaf8,#191817);--fg:light-dark(#23211f,#f1eeea);--dim:light-dark(#77716a,#a19a91);--line:light-dark(#e2ded8,#35322f);--hot:light-dark(#e8710a,#ff9838);--ok:light-dark(#2f8f5b,#5cc48c);--bad:light-dark(#cc3d2e,#ff7a69)}body{margin:0 auto;padding:10vh 24px 48px;max-width:720px;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,"PingFang SC","Microsoft YaHei",sans-serif}h1{margin:0 0 32px;font-size:26px;overflow-wrap:anywhere}header h1{margin:0}ul{margin:0;padding:0;list-style:none}a{color:inherit;text-decoration:none}a:hover{color:var(--hot)}.open{color:var(--hot)}#theme{position:fixed;top:20px;right:20px;width:22px;height:22px;margin:0;appearance:none;cursor:pointer;border:1.6px solid var(--dim);border-radius:50%;background:linear-gradient(90deg,transparent 50%,var(--dim) 50%)}#theme:focus-visible{outline:2px solid var(--hot);outline-offset:3px}@media print{#theme{display:none}}`;
}
const themeSwitch = () => `<input type="checkbox" id="theme" title="${t('theme')}" aria-label="${t('theme')}">`;

// Writes a page that lists every course in the folder, once there are several. A file with the same name that the
// exporter did not create is left untouched.
// => { page: its name or null, courses: those in the folder, lost: why the page could not be saved }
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
  const lang = t('lang');
  rows.sort((a, b) => a[0].localeCompare(b[0], lang));
  const page = `<!DOCTYPE html><html lang="${lang}"><meta charset="utf-8">${MARK}<meta name="viewport" content="width=device-width"><title>${t('libraryTitle')}</title><style>${pageStyle()}li a{display:flex;gap:24px;justify-content:space-between;align-items:baseline;padding:16px 4px;border-bottom:1px solid var(--line);overflow-wrap:anywhere}time{flex:none;color:var(--dim);font-size:13px}</style>
${themeSwitch()}<h1>${t('libraryTitle')}</h1><ul>${rows.map(([title, folder, date]) => `<li><a href="${encodeURIComponent(folder)}/index.html">${esc(title)}<time>${esc(new Date(date).toLocaleDateString(lang, { dateStyle: 'medium' }))}</time></a></li>`).join('')}</ul>
<script>window.moCourses = ${JSON.stringify(rows.map(([title, folder, , search]) => [folder, title, search])).replace(/</g, '\\u003c')};
${await viewerScript(t('copySearchAll'))}</script></html>`;
  let h;
  try { h = await dir.getFileHandle(LIBRARY, { create: true }); const w = await h.createWritable(); await w.write(page); await w.close(); }
  catch (e) { // do not leave an empty file, which the next export would mistake for one of the user's
    if (h && await h.getFile().then(f => !f.size, () => false)) await dir.removeEntry(LIBRARY).catch(() => {});
    return { page: null, courses, lost: e.name === 'AbortError' ? t('blocked') : e.message };
  }
  return { page: LIBRARY, courses };
}
