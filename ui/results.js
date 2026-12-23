import { t } from '../i18n.js';
import { openCopy } from '../open.js';
import { notify } from './attention.js';
import { $, collapseList, makeIcon, rowContent, make } from './dom.js';
import { courseCount, formatDate, missingCount, incompleteCount } from './format.js';
import { chosen, page, q } from './page.js';
import { showCounts, updateBar, showStatus } from './progress.js';
import { headline, folderName, state, title } from './state.js';
import { summary } from './summary.js';

// The new and missing items of a course
/** @param {Result} r @param {() => void} retry */
function parts(r, retry) {
  const { report } = r.ex;
  const label = (name, url) => { // files that were never opened have no name, only an address
    if (name && !/^https?:/.test(name)) return name;
    try { const u = new URL(url || name); return decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || u.hostname); } catch { return name || url; }
  };
  const part = (icon, text, cls, rows, open, last) => {
    if (!rows.length) return null;
    const seen = {}, list = make('ul', '', ...rows.map(([name, url, note, old]) => {
      const text = label(name, url), nth = seen[text + note] = (seen[text + note] || 0) + 1; // several videos on a page can share its name
      const a = make(/^https?:/.test(url) ? 'a' : 'span', '', nth > 1 ? `${text} (${nth})` : text);
      if (a.localName === 'a') { a.href = url; a.title = url; a.target = '_blank'; a.rel = 'noreferrer'; }
      const mark = old && make('span', 'mark', makeIcon('i-retry'), make('span', 'sr', t('updated'))); if (mark) mark.title = t('updated');
      return make('li', 'pair', a, note && make('small', '', note), mark);
    }));
    const all = make('details', 'part', make('summary', cls, ...rowContent(icon, text, String(rows.length)), makeIcon('i-more')), list, collapseList(list), last);
    all.open = open; return all;
  };
  // Retrying cannot recover items that no longer exist or that the user has no access to
  let again = null;
  if (!r.partial && report.failed.some(([, , why]) => why !== t('notThere') && why !== t('noAccess'))) {
    again = make('button', 'text', t('retry')); again.type = 'button';
    again.onclick = () => { chosen.clear(); chosen.add(r.id); retry(); };
  }
  return [
    part('i-alert', t('failed'), 'bad', report.failed, true, again),
    ...report.lost.map(([file, why, effect]) => limit(effect, why, file)),
    part('i-new', t('fresh'), 'new', [...report.fresh].sort((a, b) => Number(a[2]) - Number(b[2])).map(([name, path, old, section]) => [name, path, section, old]), !report.failed.length),
    r.since && !r.fresh && r.failed && make('div', 'row', ...rowContent('i-new', t('nothingNew', formatDate(r.since)))), // otherwise the headline says so
    part('i-file', t('leftOut'), '', report.skipped),
  ].filter(Boolean);
}
// A feature that does not work because one of the copy's own files was blocked. No course content is missing
const limit = (effect, why, file) => { const row = make('div', 'row limit', ...rowContent('i-alert', effect, why)); row.title = file; return row; };

// Shows how the export ended. kept: the result of writeLibrary. retry(): exports the chosen courses again
/** @param {Result[]} results @param {Awaited<ReturnType<typeof import('../export/library.js').writeLibrary>> | null} kept @param {() => void} retry */
export function showResults(results, kept, retry) {
  const bad = results.filter(r => r.error || r.partial), one = results.length === 1 && results[0];
  const sum = f => results.reduce((n, r) => n + (r.ex ? f(r) : 0), 0), missing = sum(r => r.failed);
  if (bad.length) { // select only the incomplete courses, so that they can be retried
    chosen.clear(); bad.forEach(r => chosen.add(r.id));
    q.set('pick', [...chosen].join()); history.replaceState(null, '', '?' + q);
  } else { page.best = 100; updateBar(); }
  // For several courses, the headline counts the incomplete ones, which matches the number marked in the list
  const lacking = results.filter(r => r.error || r.partial || r.failed).length, count = one ? missing : lacking;
  // stopped: nothing was changed. bad: there is no complete copy. some: the copy is complete except for the items in the headline
  const [end, head] = one && one.error ? one.error === t('stopped') ? ['stopped', t('stopped')] : ['bad', t('notSaved')]
    : one && one.partial ? ['bad', t('notFinished')]
    : !one && lacking ? [bad.length < results.length ? 'some' : 'bad', incompleteCount(lacking)]
    : missing ? ['some', missingCount(missing)]
    : one ? ['ok', one.since && !one.fresh ? t('nothingNew', formatDate(one.since)) : t('courseSaved')]
    : ['ok', t('coursesSaved', results.length)];
  if (!one) title(courseCount(results.length));
  page.view = (one ? one.ex : kept?.page) ? () => openCopy(page.folder, one ? one.folder : '').catch(e => { $('hint').textContent = e.message; }) : null;
  state(bad.length ? 'fail' : 'done'); document.body.dataset.end = end; headline(head);
  $('view').textContent = one ? t('openCopy') : t('openAll'); if (!bad.length) $('go-text').textContent = $('view').textContent;
  if (bad.some(r => r.partial || r.error === t('stopped') || r.error === t('notReached'))) $('go-text').textContent = t('goOn');
  $('count').lastElementChild.textContent = count > 99 ? '99+' : count;
  showStatus(one && end === 'bad' && one.error || ''); $('now').hidden = !$('now').textContent;

  showCounts({ pages: sum(r => r.ex.count.pages), files: sum(r => r.ex.count.files), bytes: sum(r => r.ex.count.bytes), reused: sum(r => r.ex.count.reused) });
  if (!one && !kept?.page && sum(() => 1)) $('hint').textContent = t('openEach'); // there is no course list page to open
  if (one?.ex && page.folder.name !== one.folder) $('place-name').title = `${folderName()} / ${one.folder}`;

  $('results').replaceChildren();
  if (kept?.lost) $('results').append(limit(t('lostList'), kept.lost, 'Moodle.html'));
  for (const r of results) {
    const more = r.ex ? parts(r, retry) : [], row = summary(r, one), course = more.length ? make('details', 'course', make('summary', '', ...row, makeIcon('i-more')), ...more) : make('div', 'row', ...row);
    if (more.length && one) course.open = true;
    $('results').append(course);
  }
  notify(one && end === 'bad' && one.error ? `${head}: ${one.error}` : head); $('head').focus({ preventScroll: true });
}
