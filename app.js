import { giveBack } from './access.js';
import { translatePage } from './i18n.js';
import { findMoodle, openMoodle } from './ui/connect.js';
import { listCourses } from './ui/courses.js';
import { $ } from './ui/dom.js';
import { choosePlace, ready, refused } from './ui/folder.js';
import { list, page, root } from './ui/page.js';
import { logIn, resume, start, stop } from './ui/run.js';
import { prepare, state } from './ui/state.js';

translatePage();

// Light or dark: follows the system until the user chooses
$('theme').onclick = () => {
  const dark = (localStorage.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  document.documentElement.dataset.theme = localStorage.theme = dark ? 'light' : 'dark';
};

$('view').onclick = () => page.view();
$('go').onclick = () => {
  const s = document.body.dataset.state;
  if (s === 'folder') choosePlace().catch(refused);
  else if (s === 'idle') start();
  else if (s === 'run') stop();
  else if (s === 'offline') resume();
  else if (s === 'login') logIn();
  else if (s === 'fail') start();
  else if (s === 'done') page.view();
  else if (s === 'none') openMoodle();
};

// Show nothing until the last folder is known, so that the page does not change while the user is looking at it
await Promise.race([ready, new Promise(r => setTimeout(r, 1000))]);
giveBack().catch(console.error); // from an interrupted export
if (!root || !list.length) findMoodle();
else {
  new BroadcastChannel('moodle').postMessage('found');
  state('idle'); listCourses(); prepare();
}
