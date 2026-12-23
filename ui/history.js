import { t } from '../i18n.js';
import { $, collapseList, makeIcon, make } from './dom.js';
import { formatDate, lines } from './format.js';
import { page, root } from './page.js';

// The export history, most recent first. It is stored only in this browser, and the user can clear it
/** @returns {HistoryEntry[]} */
export function loadHistory() { try { return JSON.parse(localStorage.history).filter(e => e?.date); } catch { return []; } }
/** @param {Result[]} results @param {HistoryEntry[]} courses */
export function addToHistory(results, courses) {
  const all = loadHistory(), date = new Date().toISOString();
  for (const r of results) if (r.ex) {
    const { pages, files, bytes, reused } = r.ex.count;
    all.push({ root, id: r.id, name: r.label, date, folder: page.folder?.name || r.folder, pages, files, reused, mb: +(bytes / 1048576).toFixed(1), fresh: r.fresh, failed: r.failed, partial: r.partial });
  }
  // Add courses saved to the folder before the history existed
  for (const c of courses) if (!all.some(e => e.root === c.root && e.id === c.id)) all.push(c);
  localStorage.history = JSON.stringify(all.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 100));
}
// Shows the history until a Moodle site is known. After that, the course list shows when each course was last saved
export function showHistory() {
  const all = loadHistory(), s = document.body.dataset.state;
  $('history').hidden = s !== 'none' || !all.length;
  const last = all.filter((e, i) => all.findIndex(o => o.root === e.root && o.id === e.id) === i); // only the latest export of each course
  $('entries').replaceChildren(...last.map(e => {
    const li = document.createElement('li'), b = document.createElement('button'), n = document.createElement('b'), when = document.createElement('time'), bad = e.partial ? t('unfinished') : e.failed ? `${t('failed')}: ${e.failed}` : '';
    n.textContent = e.name; when.textContent = formatDate(e.date); when.title = new Date(e.date).toLocaleString(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' });
    const icon = makeIcon(bad ? 'i-alert' : 'i-done'); icon.classList.toggle('bad', !!bad);
    b.append(icon, n, bad && make('span', 'sr', bad), when); b.title = lines(bad, t('exportAgain'));
    b.onclick = () => location.assign('app.html?' + new URLSearchParams({ root: e.root, course: e.id, name: e.name }));
    li.append(b); return li;
  }));
  while ($('entries').nextElementSibling !== $('forget')) $('entries').nextElementSibling.remove();
  $('entries').after(...[collapseList($('entries'))].filter(Boolean));
}
$('forget').onclick = () => { localStorage.removeItem('history'); $('history').open = false; showHistory(); };
