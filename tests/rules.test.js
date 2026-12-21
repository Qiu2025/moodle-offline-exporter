import test from 'node:test';
import assert from 'node:assert/strict';
import { Rules, parsePluginfile, relPath, safeName } from '../rules.js';

const root = 'https://example.com/campus';
const rules = new Rules(root, 7);
const kind = path => rules.classify(root + path).kind;

test('opens pages that belong to the course', () => {
  for (const path of [
    '/course/view.php?id=7', '/course/section.php?id=3', '/mod/page/view.php?id=1', '/mod/forum/discuss.php?d=2',
    '/mod/quiz/review.php?attempt=5', '/mod/book/view.php?id=1&chapterid=2', '/grade/report/user/index.php?id=7',
  ]) assert.equal(kind(path), 'page', path);
});

test('never opens a link that could change something', () => {
  for (const path of [
    '/login/logout.php?sesskey=x', '/mod/page/view.php?id=1&sesskey=x', '/mod/quiz/startattempt.php?cmid=1', '/mod/quiz/attempt.php?attempt=1',
    '/mod/assign/view.php?id=1&action=editsubmission', '/mod/forum/post.php?delete=1', '/course/view.php?id=8', '/user/view.php?id=2',
  ]) assert.equal(kind(path), 'internal', path);
});

test('tells files, external sites and other sites under the same host apart', () => {
  assert.equal(kind('/pluginfile.php/1/mod_resource/content/2/a.pdf?forcedownload=1'), 'file');
  assert.equal(rules.classify('https://example.org/x').kind, 'external');
  assert.equal(rules.classify('https://example.com/campus2/course/view.php?id=7').kind, 'external');
  assert.equal(rules.classify('javascript:void(0)').kind, 'none');
});

test('gives one address to the same page', () => {
  const key = p => rules.classify(root + p).key;
  assert.equal(key('/mod/page/view.php?id=1&forceview=1#top'), key('/mod/page/view.php?id=1'));
  assert.equal(key('/course/view.php?id=7&section=0'), key('/course/view.php?id=7'));
});

test('makes file names that Windows and macOS accept', () => {
  assert.equal(safeName('Tema 1: ¿qué?/a.pdf'), 'Tema 1- ¿qué--a.pdf');
  assert.equal(safeName('CON'), '_CON');
  assert.equal(safeName('fin. '), 'fin');
  const long = safeName('x'.repeat(300) + '.pdf', 64);
  assert.equal(long.length, 64);
  assert.ok(long.endsWith('.pdf'));
});

test('reads file addresses and writes relative links', () => {
  assert.deepEqual(parsePluginfile(`${root}/pluginfile.php/9/mod_folder/content/3/sub/Gu%C3%ADa.pdf`),
    { ctx: '9', component: 'mod_folder', area: 'content', item: '3', dirs: ['sub'], name: 'Guía.pdf' });
  assert.equal(relPath('pages/a.html', 'files/01 - A/b#1.pdf'), '../files/01%20-%20A/b%231.pdf');
});
