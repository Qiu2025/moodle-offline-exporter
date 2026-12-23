import { $, rowContent, make } from './dom.js';
import { fileCount, lines, mb, newCount, pageCount } from './format.js';
import { page } from './page.js';
import { progressHeadline, headline, percent, tabTitle } from './state.js';
import { summary } from './summary.js';

const steps = $('steps'), stages = steps.querySelectorAll('li'); // rows() moves it into the row of the current course

export function progress(p) {
  page.part = Math.max(page.part, p); page.best = Math.max(page.best, (100 * page.nth + (page.at ? 80 + page.part / 5 : page.part * .8)) / page.jobs.length);
  stages[page.at].style.setProperty('--p', page.part + '%'); updateBar(); tabTitle();
}
export function updateBar() {
  $('flow').style.setProperty('--p', page.best + '%'); $('flow').ariaValueNow = String(Math.floor(page.part));
  if (document.body.dataset.state === 'run') headline(progressHeadline());
  const row = $('results').querySelector('.live small'); if (row) row.textContent = percent();
}
// Shows one row per course, as in the results. The row of the current course contains its stages
export function showRows(results) {
  $('results').replaceChildren(...page.jobs.map(([, label], i) => i < results.length ? make('div', 'row', ...summary(results[i])) : make('div', i === page.nth ? 'live' : '', make('div', 'row', ...rowContent('i-ring', label, i === page.nth && ' ')))));
  $('results').querySelector('.live').append(steps);
}
export function startStage(n) {
  page.at = n - 1; page.part = 0;
  [...stages].forEach((li, i) => { li.className = i < page.at ? 'past' : ''; li.ariaCurrent = i === page.at ? 'step' : null; li.style.setProperty('--p', i < page.at ? '100%' : '0%'); li.querySelector('small').textContent = ''; });
}
// Shows the totals for all courses. reused: files that were already in the folder
export function showCounts({ pages, files, bytes, reused }) {
  const news = files - reused; $('sum').title = pages ? pageCount(pages) : '';
  $('sum').textContent = reused ? lines(fileCount(files), news && newCount(news)) : files ? lines(fileCount(files), mb(bytes) !== '0' && mb(bytes) + ' MB') : '';
}

// Shows a status message. item: whether it is the name of a saved item, of which there can be many per second
let shown = 0;
export function showStatus(text, item) {
  if (item && Date.now() - shown < 300) return; // too fast to read
  shown = Date.now(); $('now').textContent = text; stages[page.at].querySelector('small').textContent = text; // also shown next to the current stage
}
