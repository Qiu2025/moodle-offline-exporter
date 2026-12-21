// Runs the real extension in a real Chromium against the fake Moodle, then opens the copy offline.
// Two things differ from normal use, because no test can click them: the site permission is granted
// up front, and the folder picker returns the browser's private file system.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { startMoodle, PDF } from './fake-moodle.js';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moodle-offline-'));
let site, browser, id;

before(async () => {
  site = await startMoodle();
  const ext = path.join(tmp, 'ext');
  fs.mkdirSync(ext);
  for (const f of fs.readdirSync(repo)) if (/\.(js|html|css)$|^(icons|_locales)$|^manifest\.json$/.test(f)) fs.cpSync(path.join(repo, f), path.join(ext, f), { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json')));
  manifest.host_permissions = ['http://127.0.0.1/*'];
  fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify(manifest));
  browser = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    channel: 'chromium', headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  id = new URL(worker.url()).host;
});
after(async () => { await browser?.close(); site?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

async function openApp() {
  const app = await browser.newPage();
  await app.addInitScript(() => { window.showDirectoryPicker = () => navigator.storage.getDirectory(); });
  await app.goto(`chrome-extension://${id}/app.html?${new URLSearchParams({ root: site.root, course: '7', name: 'Curso de prueba' })}`);
  return app;
}
const state = (app, s) => app.waitForSelector(`body[data-state=${s}]`, { timeout: 60000 });

async function save(app, to) { // private file system -> disk
  const files = await app.evaluate(async () => {
    const out = [];
    const walk = async (dir, at) => {
      for await (const [name, h] of dir) {
        if (h.kind === 'directory') { await walk(h, at + name + '/'); continue; }
        const bytes = new Uint8Array(await (await h.getFile()).arrayBuffer());
        let s = ''; for (const b of bytes) s += String.fromCharCode(b);
        out.push([at + name, btoa(s)]);
      }
    };
    await walk(await navigator.storage.getDirectory(), '');
    return out;
  });
  for (const [name, data] of files) { fs.mkdirSync(path.dirname(path.join(to, name)), { recursive: true }); fs.writeFileSync(path.join(to, name), Buffer.from(data, 'base64')); }
  return files.map(f => f[0].replace(/^[^/]+\//, ''));
}

test('a page that is not a course offers nothing to click', async () => {
  const app = await browser.newPage();
  await app.goto(`chrome-extension://${id}/app.html?error=not-course`);
  assert.ok(await app.locator('#go').isDisabled());
  await app.close();
});

test('exports the course, and the copy works offline', async () => {
  const app = await openApp();
  await app.click('#go'); await state(app, 'done');
  const out = path.join(tmp, 'copy');
  const files = await save(app, out);
  await app.close();
  const dir = path.join(out, 'Curso de prueba');

  const guide = files.find(f => /^files\/01 - Tema 1\/Guía\.pdf$/.test(f));
  assert.ok(guide, `file sorted by section, got ${files.filter(f => f.startsWith('files/'))}`);
  assert.deepEqual(fs.readFileSync(path.join(dir, guide)), PDF);
  assert.ok(files.includes('pages/page-1.html') && files.includes('pages/quiz-6.html'));
  assert.ok(!files.includes('pages/page-5.html'), 'a page of another course was saved');

  for (const bad of ['/login/logout', '/mod/quiz/startattempt', '/mod/lesson/', '/user/view']) assert.ok(!site.hits.some(h => h.startsWith(bad)), `opened ${bad}`);
  for (const f of files.filter(f => /\.(html|css|json)$/.test(f))) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /SECRET1/, `session key in ${f}`);

  const report = fs.readFileSync(path.join(dir, 'report.html'), 'utf8');
  for (const item of ['falta.pdf', 'lesson/view.php?id=3', 'https://example.org/lectura']) assert.ok(report.includes(item), `${item} missing from the report`);

  const viewer = await chromium.launch();
  try {
    const page = await (await viewer.newContext({ offline: true })).newPage();
    const broken = [];
    page.on('requestfailed', r => broken.push(r.url()));
    page.on('pageerror', e => broken.push(e.message));
    for (const f of files.filter(f => /^(index|pages\/.*)\.html$/.test(f))) {
      await page.goto(pathToFileURL(path.join(dir, f)).href);
      assert.equal(await page.locator('#courseindex .courseindex-link').count(), 2, `course index in ${f}`);
      assert.equal(await page.getByText('TOUR').count(), 0, `tour popup in ${f}`);
      for (const href of await page.$$eval('a[href]', a => a.map(x => x.href))) {
        if (href.startsWith('file:') && !fs.existsSync(fileURLToPath(href.split('#')[0]))) broken.push(`${f} -> ${href}`);
      }
    }
    await page.goto(pathToFileURL(path.join(dir, 'index.html')).href);
    const content = page.locator('#c1'), toggle = page.locator('[data-for=sectiontoggler]');
    await toggle.click(); assert.ok(!await content.isVisible(), 'section did not collapse');
    await toggle.click(); assert.ok(await content.isVisible(), 'section did not expand');
    await content.getByText('Apuntes').click();
    assert.match(page.url(), /pages\/page-1\.html$/);
    assert.equal(await page.locator('img').evaluate(i => i.naturalWidth), 1);
    assert.deepEqual(broken, []);
  } finally { await viewer.close(); }
});

test('pauses when the session expires, resumes, and reuses saved files', async () => {
  site.loggedIn = false; site.hits.length = 0;
  const app = await openApp();
  await app.click('#go'); await state(app, 'login');
  site.loggedIn = true;
  await app.evaluate(() => window.dispatchEvent(new Event('focus')));
  await state(app, 'done');
  assert.equal(await app.innerText('#n-files'), '1');
  assert.equal(await app.innerText('#n-bytes'), '0.0');
  await app.close();
});

test('can be stopped', async () => {
  const app = await openApp();
  await app.click('#go'); await state(app, 'run'); await app.click('#go');
  await state(app, 'fail');
  await app.close();
});
