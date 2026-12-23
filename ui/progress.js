import { $, line, make } from './dom.js';
import { filesOf, lines, mb, newOf, pagesOf } from './format.js';
import { page } from './page.js';
import { how, headline, percent, tabTitle } from './state.js';
import { summary } from './summary.js';

const steps = $('steps'), stages = steps.querySelectorAll('li'); // moves into the row of the current course

export function progress(p) {
  page.part = Math.max(page.part, p); page.best = Math.max(page.best, (100 * page.nth + (page.at ? 80 + page.part / 5 : page.part * .8)) / page.jobs.length);
  stages[page.at].style.setProperty('--p', page.part + '%'); meter(); tabTitle();
}
export function meter() {
  $('flow').style.setProperty('--p', page.best + '%'); $('flow').ariaValueNow = String(Math.floor(page.part));
  if (document.body.dataset.state === 'run') headline(how());
  const row = $('results').querySelector('.live small'); if (row) row.textContent = percent();
}
// One row per course, as in the results of several. The row of the current one shows its stages
export function rows(results) {
  $('results').replaceChildren(...page.jobs.map(([, label], i) => i < results.length ? make('div', 'row', ...summary(results[i])) : make('div', i === page.nth ? 'live' : '', make('div', 'row', ...line('i-ring', label, i === page.nth && ' ')))));
  $('results').querySelector('.live').append(steps);
}
export function phase(n) {
  page.at = n - 1; page.part = 0;
  [...stages].forEach((li, i) => { li.className = i < page.at ? 'past' : ''; li.ariaCurrent = i === page.at ? 'step' : null; li.style.setProperty('--p', i < page.at ? '100%' : '0%'); li.querySelector('small').textContent = ''; });
}
// Totals of all courses: pages read, and files already in the folder
export function counts({ pages, files, bytes, reused }) {
  const news = files - reused; $('sum').title = pages ? pagesOf(pages) : '';
  $('sum').textContent = reused ? lines(filesOf(files), news && newOf(news)) : files ? lines(filesOf(files), mb(bytes) !== '0' && mb(bytes) + ' MB') : '';
}

// Shows what is being saved. item: it was just saved, and there can be many per second
let shown = 0;
export function say(text, item) {
  if (item && Date.now() - shown < 300) return; // too fast to read
  shown = Date.now(); $('now').textContent = text; stages[page.at].querySelector('small').textContent = text; // in its stage
}
