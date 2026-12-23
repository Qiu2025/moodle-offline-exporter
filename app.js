import { cleanUpExport } from './access.js';
import { translatePage } from './i18n.js';
import { findMoodle, openMoodle } from './ui/connect.js';
import { listCourses } from './ui/courses.js';
import { $ } from './ui/dom.js';
import { chooseFolder, folderLoaded, handlePickerError } from './ui/folder.js';
import { list, page, root } from './ui/page.js';
import { logIn, resume, start, stop } from './ui/run.js';
import { showSelection, state } from './ui/state.js';

translatePage();

// Follow the system colour scheme until the user chooses one
$('theme').onclick = () => {
  const dark = (localStorage.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  document.documentElement.dataset.theme = localStorage.theme = dark ? 'light' : 'dark';
};

$('view').onclick = () => page.view();
$('go').onclick = () => {
  const s = document.body.dataset.state;
  if (s === 'folder') chooseFolder().catch(handlePickerError);
  else if (s === 'idle') start();
  else if (s === 'run') stop();
  else if (s === 'offline') resume();
  else if (s === 'login') logIn();
  else if (s === 'fail') start();
  else if (s === 'done') page.view();
  else if (s === 'none') openMoodle();
};

// Wait for the last folder to load before showing anything, to avoid a layout shift
await Promise.race([folderLoaded, new Promise(r => setTimeout(r, 1000))]);
cleanUpExport().catch(console.error); // in case the last export was interrupted
if (!root || !list.length) findMoodle();
else {
  new BroadcastChannel('moodle').postMessage('found');
  state('idle'); listCourses(); showSelection();
}
