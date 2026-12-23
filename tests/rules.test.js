import test from 'node:test';
import assert from 'node:assert/strict';
import { youtubePageUrl, externalDownloadUrl, headerName, Rules, hasSecret, blockReason, parsePluginfile, relPath, safeName } from '../export/rules.js';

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
    '/mod/assign/view.php?id=1&action=editsubmission', '/mod/forum/post.php?delete=1', '/course/view.php?id=8', '/user/view.php?id=2', '/mod/someplugin/index.php?id=7',
  ]) assert.equal(kind(path), 'internal', path);
});

test('does not open activities with side effects', () => {
  for (const mod of ['page', 'forum', 'quiz', 'assign', 'choicegroup']) assert.equal(blockReason(mod, false), null, mod);
  for (const mod of ['lesson', 'scorm']) { assert.equal(blockReason(mod, false), 'mayStart', mod); assert.equal(blockReason(mod, true), null, mod); }
  for (const [mod, why] of [['lti', 'sendsData'], ['someplugin', 'unknownType'], ['vpl', 'unknownType'], ['zoom', 'sendsData']]) for (const opted of [false, true]) assert.equal(blockReason(mod, opted), why, mod);
});

test('browser filters block the same activities as the link rules', () => {
  const why = (path, opted = false) => rules.filterReason(root + path, opted);
  for (const path of ['/mod/page/view.php?id=1', '/mod/page/index.php?id=7', '/mod/lti/index.php?id=7', '/mod/forum/discuss.php?d=1', '/mod/quiz/review.php?attempt=1', '/course/view.php?id=7']) assert.equal(why(path), null, path);
  for (const [path, reason] of [['/mod/lti/launch.php?id=1', 'sendsData'], ['/mod/lesson/view.php?id=1', 'mayStart'], ['/mod/wiki/create.php?wid=1', 'mayChange'], ['/mod/quiz/attempt.php?attempt=1', 'mayChange'], ['/mod/someplugin/index.php?id=7', 'unknownType'], ['/mod/l%74i/view%2Ephp?id=1', 'sendsData']]) assert.equal(why(path), reason, path);
  assert.equal(why('/mod/lesson/view.php?id=1', true), null); assert.equal(why('/mod/lti/view.php?id=1', true), 'sendsData');
  // Interpret the filters as the browser does: | anchors the start, * matches anything
  const hit = (list, path) => list.some(f => new RegExp('^' + f.slice(1).replace(/[.?+^$()[\]{}\\|]/g, '\\$&').replace(/\*/g, '.*'), 'i').test(root + path));
  for (const opted of [false, true]) {
    const { block, allow } = rules.filters(opted);
    for (const path of ['/mod/page/view.php?id=1', '/mod/lti/view.php?id=1', '/mod/lti/launch.php?id=1', '/mod/lesson/view.php?id=1', '/mod/scorm/player.php?a=1', '/mod/wiki/create.php?wid=1', '/mod/wiki/edit.php?pageid=1', '/mod/quiz/startattempt.php', '/mod/quiz/review.php?attempt=1', '/mod/someplugin/index.php?id=7', '/mod/lti/view%2Ephp?id=1'])
      assert.equal(hit(block, path) && !hit(allow, path), !!why(path, opted) , `${path} ${opted}`);
    assert.ok(!hit(block, '/course/view.php?id=7'));
  }
});

test('distinguishes files, external sites and other sites on the same host', () => {
  assert.equal(kind('/pluginfile.php/1/mod_resource/content/2/a.pdf?forcedownload=1'), 'file');
  assert.equal(rules.classify('https://example.org/x').kind, 'external');
  assert.equal(rules.classify('https://example.com/campus2/course/view.php?id=7').kind, 'external');
  assert.equal(rules.classify('javascript:void(0)').kind, 'none');
});

test('only requests assets from scripts that serve files', () => {
  for (const p of ['/pluginfile.php/1/a/b/x.png', '/theme/image.php/boost/core/1/i', '/theme/image.php?image=i', '/pix/a.png', '/filter/tex/pix.php/x.png', '/lib/editor/tiny/loader.php/1/skin.css']) assert.ok(rules.isAsset(root + p), p);
  for (const p of ['/mod/url/view.php?id=9&redirect=1', '/mod/url/view.php?id=9&x=.woff', '/mod/url/view.php/pluginfile.php', '/course/view.php?id=7', '/login/logout.php', '/mod/url/view%2Ephp?id=9', '/mod/url/view.ph%70/a.png', '/mod/url/view%2Ephp/%E0', '/a%E0.php']) assert.ok(!rules.isAsset(root + p), p);
  assert.ok(rules.isAsset('https://example.org/a.php'));
});

test('recognises addresses that contain a token or session key', () => {
  for (const p of ['/rss/file.php/1/TOKEN/mod_forum/1/rss.xml', '/calendar/export_execute.php?userid=2&authtoken=x', '/tokenpluginfile.php/TOKEN/1/a.png', '/a.php?returnurl=%2Fb%3Fsesskey%3Dx']) assert.ok(hasSecret(root + p), p);
  assert.ok(!hasSecret(root + '/mod/page/view.php?id=1'));
});

test('normalises different addresses of the same page', () => {
  const key = p => rules.classify(root + p).key;
  assert.equal(key('/mod/page/view.php?id=1&forceview=1#top'), key('/mod/page/view.php?id=1'));
  assert.equal(key('/course/view.php?id=7&section=0'), key('/course/view.php?id=7'));
});

test('creates file names that are valid on Windows and macOS', () => {
  assert.equal(safeName('Tema 1: ¿qué?/a.pdf'), 'Tema 1- ¿qué--a.pdf');
  assert.equal(safeName('CON'), '_CON');
  for (const [bad, good] of [['nul.tar.gz', '_nul.tar.gz'], ['Desktop.ini', '_Desktop.ini'], ['web.url', 'web.url.txt'], ['contenido.pdf', 'contenido.pdf']]) assert.equal(safeName(bad), good);
  assert.equal(safeName('fin. '), 'fin');
  const long = safeName('x'.repeat(300) + '.pdf', 64);
  assert.equal(long.length, 64);
  assert.ok(long.endsWith('.pdf'));
});

test('parses file addresses and creates relative links', () => {
  assert.deepEqual(parsePluginfile(`${root}/pluginfile.php/9/mod_folder/content/3/sub/Gu%C3%ADa.pdf`),
    { ctx: '9', component: 'mod_folder', area: 'content', item: '3', dirs: ['sub'], name: 'Guía.pdf' });
  assert.equal(relPath('pages/a.html', 'files/01 - A/b#1.pdf'), '../files/01%20-%20A/b%231.pdf');
});

test('finds the download address of files on other sites', () => {
  const id = 'AbC-1_2';
  assert.equal(externalDownloadUrl(`https://drive.google.com/file/d/${id}/view?usp=sharing`), `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`);
  assert.equal(externalDownloadUrl(`https://drive.google.com/open?id=${id}&resourcekey=0-k`), `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t&resourcekey=0-k`);
  assert.equal(externalDownloadUrl(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`), `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`);
  assert.equal(externalDownloadUrl(`https://docs.google.com/presentation/d/${id}/edit`), `https://docs.google.com/presentation/d/${id}/export/pdf`);
  assert.equal(externalDownloadUrl('https://x.sharepoint.com/:x:/g/personal/a/b?e=1'), 'https://x.sharepoint.com/:x:/g/personal/a/b?e=1&download=1');
  assert.equal(externalDownloadUrl('https://example.com/a/tema.PDF?x=1'), 'https://example.com/a/tema.PDF?x=1');
  for (const no of [`https://drive.google.com/drive/folders/${id}`, `https://docs.google.com/forms/d/${id}/viewform`, `https://docs.google.com/document/d/e/${id}/pub`, 'https://www.youtube.com/watch?v=1', 'https://example.com/', 'javascript:1', 'https://x.sharepoint.com/:f:/g/a']) assert.equal(externalDownloadUrl(no), null, no);
  assert.equal(headerName("attachment; filename=\"a.pdf\"; filename*=UTF-8''Gu%C3%ADa%201.pdf"), 'Guía 1.pdf');
  assert.equal(headerName('attachment; filename=b.pdf'), 'b.pdf'); assert.equal(headerName(null), '');
});

test('converts YouTube embed addresses to video page addresses', () => {
  assert.equal(youtubePageUrl('https://www.youtube.com/embed/abcdefghijk?controls=0&origin=https%3A%2F%2Fexample.com&widgetid=2'), 'https://www.youtube.com/watch?v=abcdefghijk');
  assert.equal(youtubePageUrl('https://www.youtube-nocookie.com/embed/abcdefghijk'), 'https://www.youtube.com/watch?v=abcdefghijk');
  for (const as of ['https://www.youtube.com/embed/videoseries?list=1', 'https://example.com/embed/abcdefghijk', 'no es una dirección']) assert.equal(youtubePageUrl(as), as);
});
