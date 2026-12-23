import { t } from '../i18n.js';
import { $ } from './dom.js';
import { courseCount } from './format.js';
import { showHistory } from './history.js';
import { chosen, list, page } from './page.js';

const BUTTONS = { // state -> [icon, label] of the main button
  none: ['i-link', t('showCourses')], idle: ['i-save', ''], folder: ['i-folder', t('chooseFolder')], run: ['i-stop', t('stop')],
  login: ['i-login', t('login')], offline: ['i-retry', t('retry')], fail: ['i-retry', t('retry')],
  done: ['i-link', t('openCopy')],
};
// Shows the elements of a state and hides the rest
export function state(s) {
  document.body.dataset.state = s; delete document.body.dataset.end;
  const [icon = '', label = ''] = BUTTONS[s], start = s === 'idle' || s === 'folder', going = /^(run|login|offline)$/.test(s);
  $('glyph').setAttribute('href', '#' + icon); $('go-text').textContent = label; $('go').disabled = false; $('go').hidden = s === 'done' && !page.view; $('view').hidden = s !== 'fail' || !page.view;
  $('start').hidden = $('ask').hidden = s !== 'none'; $('from').hidden = $('way').hidden = $('to').hidden = $('left').hidden = s === 'none';
  $('change').hidden = $('courses').hidden = $('options').hidden = $('notes').hidden = !start; showHistory(); $('flow').ariaHidden = String(!going);
  $('why').setAttribute('href', s === 'login' ? '#i-login' : '#i-wifi');
  $('hint').textContent = '';
  $('now').hidden = true; $('head').hidden = start; $('title').hidden = !start;
  if (going) headline({ login: t('expired'), offline: navigator.onLine ? t('noReply') : t('noConnection') }[s] || progressHeadline()); $('results').hidden = start || s === 'none';
  $('status').textContent = s === 'login' || s === 'offline' ? $('head').textContent : '';
  tabTitle();
}
export const headline = text => { $('head').textContent = text; };
export const percent = () => (Math.floor(page.part) / 100).toLocaleString(document.documentElement.lang, { style: 'percent' });
export const progressHeadline = () => page.jobs.length > 1 ? t('nth', page.nth + 1, page.jobs.length) : t('savingOne');
export const title = text => { page.name = text; if (document.body.dataset.state === 'none') $('ask').textContent = text; tabTitle(); };

// Shows what will be saved and where. The button asks for the folder first, so that each click opens only one prompt
export function showSelection() {
  if (!/^(idle|folder)$/.test(document.body.dataset.state)) return;
  state(page.folder ? 'idle' : 'folder');
  const n = chosen.size, one = n === 1 && list.find(c => chosen.has(c[0]));
  title(one ? one[1] : n ? courseCount(n) : t('yourCourses')); document.body.toggleAttribute('data-many', !one);
  $('place-name').textContent = $('place-name').title = folderName(); $('place-name').hidden = !page.folder; $('change').title = page.folder ? t('change') : t('chooseFolder'); $('change').ariaLabel = page.folder ? `${t('change')}: ${folderName()}` : t('chooseFolder'); $('example').hidden = !!page.folder;
  $('sum').textContent = '';
  if (page.folder) { $('go-text').textContent = saveLabel(); $('go').disabled = !n; }
}
export const folderName = () => page.folder ? page.folder.name || t('libraryTitle') : '';
const saveLabel = () => chosen.size < 2 ? t('saveCourse') : t('saveCourses', chosen.size);
// The tab title shows the progress, since the user is probably in another tab
export function tabTitle() {
  const s = document.body.dataset.state;
  if (s === 'run' && page.jobs.length > 1) { document.title = `${page.nth + 1}/${page.jobs.length} · ${page.jobs[page.nth][1]}`; return; }
  document.title = ({ run: `${Math.floor(page.part)}% · `, login: '⚠ ', offline: '⚠ ', fail: '⚠ ', done: '✓ ' }[s] || '') + page.name;
}
