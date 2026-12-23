// Runs the extension in Chromium against a fake Moodle server, and then opens the copy offline.
// Tests cannot interact with browser prompts, so two things differ from normal use: site access is granted in
// advance, and the folder picker returns the origin private file system.
import test, { after, afterEach, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { startMoodle, PDF } from './fake-moodle.js';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moodle-offline-'));
let site, browser, id, worker;
// Occasionally a tab crashes before Playwright knows its address, and the run fails without saying when. Log it to help debugging
process.prependListener('unhandledRejection', e => console.log(`${new Date().toISOString()} ${e.stack}`));
beforeEach(t => console.log(`${new Date().toISOString()} ${t.name}`));

before(async () => {
  site = await startMoodle();
  const ext = path.join(tmp, 'ext');
  fs.mkdirSync(ext);
  for (const f of fs.readdirSync(repo)) if (/\.(js|html|css)$|^(export|ui|icons|_locales|vendor)$|^manifest\.json$/.test(f)) fs.cpSync(path.join(repo, f), path.join(ext, f), { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json')));
  manifest.host_permissions = ['http://127.0.0.1/*', 'http://127.0.0.2/*'];
  fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify(manifest));
  // Shorten the timeouts for stalled connections and for panels that never load
  for (const [f, from, to] of [['export/common.js', 'STALL_TIMEOUT = 60000', 'STALL_TIMEOUT = 3000'], ['export/common.js', 'EXTERNAL_TIMEOUT = 15000', 'EXTERNAL_TIMEOUT = 1000'], ['export/common.js', 'LOAD_TIMEOUT = 45000', 'LOAD_TIMEOUT = 4000'], ['export/common.js', 'SAVE_INTERVAL = 5000', 'SAVE_INTERVAL = 0'], ['export/capture.js', 'const until = Date.now() + 8000; unloaded', 'const until = Date.now() + 1500; unloaded']]) {
    const code = fs.readFileSync(path.join(ext, f), 'utf8'); assert.ok(code.includes(from), f);
    fs.writeFileSync(path.join(ext, f), code.replace(from, to));
  }
  browser = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    channel: 'chromium', headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  browser.on('page', p => p.on('crash', () => console.log(`a page crashed: ${p.url()}`)));
  worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  id = new URL(worker.url()).host;
});
// After a failed test, log the open tabs, close them and reset the session, so that the next test starts clean
afterEach(async t => {
  if (t.passed || !browser) return;
  const left = browser.pages().slice(1); // the first is the blank page the browser starts with
  const tabs = await Promise.race([worker.evaluate(async () => (await chrome.tabs.query({})).map(t => `${t.active ? '>' : ' '} ${t.id} ${t.url || '(address not readable)'}`)), new Promise(r => setTimeout(r, 5000, ['the browser is not responding']))]).catch(e => [e.message]);
  console.log(['open tabs (> active):', ...tabs, 'pages:', ...left.map(p => p.url())].join('\n'));
  Object.assign(site, { loggedIn: true, sso: false, guests: false });
  await Promise.race([Promise.allSettled(left.map(p => p.close())), new Promise(r => setTimeout(r, 5000))]);
});
after(async () => { await browser?.close(); site?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

async function openApp({ query = { root: site.root, course: '7', name: 'Curso de prueba' } } = {}) {
  const app = await browser.newPage();
  await app.addInitScript(() => { window.showDirectoryPicker = () => navigator.storage.getDirectory(); });
  await app.addInitScript(() => { localStorage.others ??= 'no'; }); // access to all sites cannot be granted here, so turn external files off unless a test needs them
  const { list, ...rest } = query;
  if (list) await app.addInitScript(kept => { sessionStorage.list ??= kept; }, JSON.stringify({ root: rest.root, courses: list }));
  await app.goto(`chrome-extension://${id}/app.html?${new URLSearchParams(rest)}`);
  return app;
}
const state = (app, s) => app.waitForSelector(`body[data-state=${s}]`, { timeout: 60000 });
const second = app => app.waitForSelector('#steps li:last-child[aria-current]', { timeout: 60000 }); // the second stage has started
// Polls until so() returns true. waitForFunction does not work here, since it does not await promises and treats them as truthy
const until = async (so, ms = 5000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 50))) if (await so()) return true; return false; };
// Opens the page that follows a login. The extension may close the tab before it has loaded
const enter = (tab, url) => tab.goto(url, { waitUntil: 'commit' }).catch(e => { if (!tab.isClosed()) throw e; });
const ready = app => app.waitForSelector('body:is([data-state=idle], [data-state=folder])', { timeout: 60000 });
// The main button asks for a folder until one is chosen, and then starts the export
const folder = async app => { await app.waitForSelector('body[data-state]'); if (await app.getAttribute('body', 'data-state') === 'folder') { await app.click('#go'); await state(app, 'idle'); } };
const begin = async app => { await folder(app); await app.click('#go'); };

// Everything the results show: the headline, the counts (pages are in the tooltip), the lists and their links
const outcome = async app => (await app.evaluate(() => [head.textContent, sum.title, sum.textContent, document.getElementById('now').textContent, results.textContent, ...[...document.querySelectorAll('#results a')].map(a => a.href)])).join('\n').replaceAll('\u00a0', ' ');
const chose = app => app.locator('#list label:has(:checked) span').allInnerTexts(); // the selected courses
const opens = app => app.getAttribute('#place-name', 'title');
// Waits until at least this many pages and files are shown as saved
const saved = (app, pages, files = 0, what = 'files?') => app.waitForFunction(([pages, files, what]) => {
  const sum = document.getElementById('sum'), count = (text, what) => +(text.match(what)?.[1] || 0);
  return count(sum.title, /(\d+)\spages?/) >= pages && count(sum.textContent, new RegExp(`(\\d+)\\s${what}`)) >= files;
}, [pages, files, what]);
const latest = app => app.evaluate(() => JSON.parse(localStorage.history)[0]); // the history entry of the last export
const clear = app => app.evaluate(async () => { const top = await navigator.storage.getDirectory(); for await (const n of top.keys()) await top.removeEntry(n, { recursive: true }); });

// Blocks some files in the same way as Chromium. Antivirus software deletes a file after it is moved into place, while Safe
// Browsing (early) blocks it before that. window.refused: the name of the file for each blocked attempt
const refuse = (app, names, early = false) => app.evaluate(([names, early]) => {
  const file = FileSystemFileHandle.prototype, dir = FileSystemDirectoryHandle.prototype, open = file.createWritable, find = dir.getFileHandle;
  window.refused ??= [];
  dir.getFileHandle = async function (...a) { const h = await find.apply(this, a); h.where = this; return h; };
  file.createWritable = async function (...a) {
    const w = await open.apply(this, a);
    if (new RegExp(names).test(this.name)) w.close = async () => {
      refused.push(this.name);
      if (early) await w.abort(); else { await WritableStream.prototype.close.call(w); await this.where.removeEntry(this.name); }
      throw new DOMException(early ? 'Blocked by Safe Browsing.' : 'Aborted due to security policy.', 'AbortError');
    };
    return w;
  };
}, [names, early]);
const refused = app => app.evaluate(() => window.refused);

async function save(app, to) { // copies the origin private file system to disk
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

test('continues automatically once a tab shows Moodle, when opened from another site', async () => {
  const app = await openApp({ query: { error: 'not-moodle' } });
  await state(app, 'none');
  await app.fill('#address', 'no es'); await app.click('#go');
  assert.match(await app.innerText('#wrong'), /valid address/, 'accepted an invalid address');
  const tab = await browser.newPage(); await tab.goto(`${site.root}/course/view.php?id=7`);
  await ready(app);
  assert.deepEqual(await chose(app), ['Curso de prueba']);
  await tab.close(); await app.close();
});

test('opens Moodle from its address, waits for the login and returns', async () => {
  site.loggedIn = false;
  const app = await openApp({ query: { error: 'not-moodle' } });
  await state(app, 'none');
  await app.evaluate(() => { chrome.permissions.request = async o => { localStorage.wanted = o.origins; return true; }; }); // tests cannot click the prompt
  await app.fill('#address', site.root);
  const [tab] = await Promise.all([browser.waitForEvent('page'), app.keyboard.press('Enter')]);
  await app.waitForSelector('body[data-step=signin]');
  assert.equal(await app.getAttribute('body', 'data-state'), 'none', 'continued without a login');
  site.loggedIn = true; await enter(tab, site.root + '/my/courses.php');
  await ready(app);
  assert.equal(await app.evaluate(() => localStorage.wanted), new URL(site.root).origin.replace(/:\d+$/, '') + '/*', 'requested access to more than this site');
  assert.equal(await app.evaluate(async () => (await chrome.tabs.getCurrent()).active), true, 'did not return to the export page');
  assert.equal(await app.locator('#list label').count(), 3);
  await tab.close(); await app.close();
});

// Enters an address on the first screen and submits it. The access prompt is stubbed, since tests cannot click it
async function type(app, address) {
  await state(app, 'none');
  await app.evaluate(() => { chrome.permissions.request = async () => true; });
  await app.fill('#address', address); await app.click('#go');
}
const step = (app, s) => app.waitForSelector(`body[data-step=${s}]`, { timeout: 15000 });
// The address of the active tab, or 'exporter' for the export page, whose address older versions of Chromium do not expose
const inFront = app => app.evaluate(async () => {
  const [seen] = await chrome.tabs.query({ active: true, currentWindow: true });
  return seen.id === (await chrome.tabs.getCurrent()).id ? 'exporter' : seen.url;
});

test('opens the login page from a public home page, with or without guest access', async () => {
  for (const guests of [false, true]) {
    site.loggedIn = false; site.guests = guests;
    const app = await openApp({ query: { error: 'not-moodle' } });
    const opened = browser.waitForEvent('page'); await type(app, site.root + '/');
    await step(app, 'signin'); const tab = await opened;
    assert.equal(tab.url(), site.root + '/login/index.php', 'stayed on a page without a login form');
    assert.ok(await until(async () => await inFront(app) === tab.url()), 'the login page is not the active tab');
    assert.equal(await app.innerText('#site-name'), new URL(site.root).host);
    site.loggedIn = true; await enter(tab, site.root + '/');
    await ready(app);
    assert.equal(await inFront(app), 'exporter', 'did not return to the export page');
    assert.ok(await until(() => tab.isClosed()), 'did not close the Moodle tab it opened'); await app.close();
  }
  site.guests = false;
});

test('lets the user choose when the address links to several Moodle sites', async () => {
  site.loggedIn = false; site.told = false;
  const app = await openApp({ query: { error: 'not-moodle' } });
  const opened = browser.waitForEvent('page'); await type(app, site.origin);
  await step(app, 'several'); const tab = await opened;
  assert.deepEqual(await app.locator('#sites b').allInnerTexts(), ['Grados', 'Másteres']);
  assert.equal(await inFront(app), 'exporter', 'switched tabs instead of showing the choice');
  assert.ok(!site.told, 'sent cookies when checking the sites');
  await app.keyboard.press('Enter'); await step(app, 'signin'); // the first one is focused
  assert.equal(tab.url(), site.root + '/login/index.php');
  site.loggedIn = true; await enter(tab, site.root + '/my/');
  await ready(app);
  await tab.close(); await app.close();
});

test('selects the Moodle site the user is logged in to, without switching tabs', async () => {
  const app = await openApp({ query: { error: 'not-moodle' } });
  await app.evaluate(() => { chrome.tabs.onActivated.addListener(() => { sessionStorage.left = 1; }); });
  const opened = browser.waitForEvent('page'); await type(app, site.origin); const tab = await opened;
  await ready(app);
  assert.equal(await app.locator('#list label').count(), 3);
  assert.ok(!await app.evaluate(() => sessionStorage.left), 'switched to another tab unnecessarily');
  if (!tab.isClosed()) await tab.waitForEvent('close', { timeout: 3000 });
  await app.close();
});

test('shows an error when the address has no Moodle site or does not respond', async () => {
  const app = await openApp({ query: { error: 'not-moodle' } });
  for (const [address, says] of [[site.origin + '/ayuda.html', /No Moodle/], ['http://127.0.0.1:9', /not responding/]]) {
    const opened = browser.waitForEvent('page'); await type(app, address); const tab = await opened;
    await app.waitForSelector('#wrong:not([hidden])', { timeout: 15000 });
    assert.match(await app.innerText('#wrong'), says); assert.equal(await app.getAttribute('body', 'data-step'), 'start');
    assert.equal(await app.evaluate(() => document.activeElement.id), 'address');
    if (!tab.isClosed()) await tab.waitForEvent('close', { timeout: 3000 });
  }
  await app.evaluate(() => { chrome.permissions.request = async () => false; }); await app.click('#go');
  assert.match(await app.innerText('#wrong'), /Permission is required/);
  await app.close();
});

test('suggests the toolbar icon when the login is on an inaccessible site, and closes once it is used', async () => {
  site.loggedIn = false; site.sso = true;
  const app = await openApp({ query: { error: 'not-moodle' } });
  const opened = browser.waitForEvent('page'); await type(app, site.root + '/my/courses.php');
  await step(app, 'signin'); const tab = await opened;
  assert.match(await app.innerText('#hint'), /icon/);
  await app.click('#go'); assert.equal(await app.evaluate(async () => (await chrome.tabs.getCurrent()).active), false, 'the button does not switch to Moodle');
  site.loggedIn = true; site.sso = false;
  const closed = app.waitForEvent('close'), other = await openApp(); await closed;
  await other.close(); await tab.close();
});

test('typing another address cancels the current search', async () => {
  const app = await openApp({ query: { error: 'not-moodle' } });
  const opened = browser.waitForEvent('page'); await type(app, site.origin + '/ayuda.html'); const tab = await opened;
  assert.equal(await app.getAttribute('body', 'data-step'), 'seek');
  await app.fill('#address', 'campus.example.com'); await step(app, 'start');
  if (!tab.isClosed()) await tab.waitForEvent('close', { timeout: 3000 });
  await app.waitForTimeout(1200);
  assert.ok(await app.locator('#wrong').isHidden(), 'showed a result for the first address'); assert.equal(await app.inputValue('#address'), 'campus.example.com');
  await app.close();
});

test('closing the tab before logging in returns to the address field', async () => {
  site.loggedIn = false;
  const app = await openApp({ query: { error: 'not-moodle' } });
  const opened = browser.waitForEvent('page'); await type(app, site.root); await step(app, 'signin');
  await (await opened).close(); await step(app, 'start');
  site.loggedIn = true; await app.close();
});

test('clicking the icon on a Moodle site while logged out fills in its address', async () => {
  site.loggedIn = false;
  const tab = await browser.newPage(); await tab.goto(site.root + '/'); await tab.bringToFront();
  const opened = browser.waitForEvent('page');
  await worker.evaluate(async () => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); chrome.action.onClicked.dispatch(t); });
  const app = await opened; await step(app, 'start');
  assert.equal(await app.inputValue('#address'), site.root);
  site.loggedIn = true; await app.close(); await tab.close();
});

test('detects Moodle despite pages that never finish loading and unresponsive tabs, without flicker', async () => {
  const stuck = await browser.newPage(); await stuck.goto(site.root + '/login/index.php');
  await stuck.evaluate(() => { window.M = { cfg: { get wwwroot() { for (;;); } } }; }); // like a frozen tab
  const app = await openApp({ query: { error: 'not-moodle' } }); await state(app, 'none');
  const tab = await browser.newPage(); await tab.goto(site.root + '/my/lento.php', { waitUntil: 'commit' });
  await ready(app);
  assert.equal(await app.locator('#list label').count(), 3);
  await app.close();

  const again = await browser.newPage(); // the first screen must not appear if Moodle is already open
  await again.addInitScript(() => { window.seen = []; new MutationObserver(() => { const s = document.body?.dataset.state; if (s) sessionStorage.seen = (sessionStorage.seen || '') + s + ' '; }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-state'] }); });
  await again.goto(`chrome-extension://${id}/app.html?error=not-moodle`); await ready(again);
  assert.ok(!/none/.test(await again.evaluate(() => sessionStorage.seen)), 'the first screen was shown briefly');
  await again.close(); await tab.close(); await stuck.close({ runBeforeUnload: false });
});

test('warns about the traces left in Moodle before every export, and the help page answers every question', async () => {
  const app = await openApp(); await folder(app);
  for (let i = 0; i < 2; i++) { assert.match(await app.innerText('#notes'), /Teachers can see[^]*shouldn’t share/); await app.reload(); await ready(app); }
  await app.evaluate(() => { localStorage.kept = localStorage.history || ''; localStorage.history = '[]'; });
  const [help] = await Promise.all([browser.waitForEvent('page'), app.click('#help')]); await help.waitForSelector('html[lang=en]');
  const all = help.locator('details'); assert.ok(await all.count() > 8);
  for (const one of await all.all()) { await one.locator('summary').click(); assert.ok((await one.locator('p').allInnerTexts()).every(Boolean), 'a question without its answer'); }
  await help.click('#forget'); assert.equal(await help.evaluate(() => localStorage.history), undefined, 'the history was not cleared'); assert.ok(await help.locator('#forget').isDisabled());
  await app.evaluate(() => { if (localStorage.kept) localStorage.history = localStorage.kept; delete localStorage.kept; });
  await help.close(); await app.close();
});

test('skips files over the size limit, and remembers the limit', async () => {
  const app = await openApp(); await ready(app);
  assert.ok(!await app.isChecked('#cap'), 'the limit is on by default'); await app.fill('#max', '50'); assert.ok(await app.isChecked('#cap'), 'entering a size did not turn the limit on');
  await app.reload(); await ready(app); assert.ok(await app.isChecked('#cap')); assert.equal(await app.inputValue('#max'), '50');
  await app.fill('#max', ''); assert.ok(!await app.isChecked('#cap')); await app.click('#cap'); assert.equal(await app.inputValue('#max'), '100', 'the limit is on without a size');
  await app.fill('#max', '0.00001'); await clear(app); await begin(app); await state(app, 'done'); // about ten bytes
  assert.match(await outcome(app), /Guía\S*[^\n]* MB, exceeds the size limit/);
  const out = path.join(tmp, 'limit'), files = await save(app, out); assert.ok(!files.some(f => /Guía\.pdf$/.test(f)), 'saved a file over the limit');
  assert.match(fs.readFileSync(path.join(out, 'Curso de prueba/index.html'), 'utf8'), /data-mo-online="[^"]*resource\/view\.php\?id=2">Guía/, 'the skipped file does not link to Moodle');
  site.unsized = true; await clear(app); await app.reload(); await begin(app); await state(app, 'done'); site.unsized = false;
  assert.match(await outcome(app), /Guía\S*Exceeds the size limit/);
  assert.ok(!(await save(app, path.join(tmp, 'unsized'))).some(f => /Guía\.pdf$/.test(f)), 'left part of a file whose size was not known in advance');
  await app.evaluate(() => { localStorage.max = ''; }); await app.reload(); await ready(app); assert.ok(!await app.isChecked('#cap'));
  await app.close();
});

test('remembers the folder, and asks for it again if it no longer exists', async () => {
  const app = await openApp(); await clear(app);
  await app.evaluate(async () => {
    localStorage.asked = 0; const top = await navigator.storage.getDirectory();
    window.showDirectoryPicker = async () => { localStorage.asked++; return top.getDirectoryHandle('Mis cursos', { create: true }); };
  });
  const asked = () => app.evaluate(() => +localStorage.asked);
  await app.click(await app.locator('#change').isVisible() ? '#change' : '#go');
  await app.waitForFunction(() => document.getElementById('place-name').textContent === 'Mis cursos');
  assert.equal(await asked(), 1);
  await app.reload(); await state(app, 'idle');
  assert.equal(await app.innerText('#place-name'), 'Mis cursos');
  await app.click('#go'); await state(app, 'done');
  assert.equal(await opens(app), 'Mis cursos / Curso de prueba');
  assert.equal(await asked(), 1, 'asked for a folder it already has');
  await clear(app); await app.reload(); await state(app, 'idle');
  await app.click('#go'); await state(app, 'folder');
  assert.match(await app.innerText('#hint'), /“Mis cursos” could not be found/); assert.ok(await app.locator('#place-name').isHidden());
  assert.equal(await app.innerText('#go'), 'Choose folder'); assert.equal(await asked(), 1, 'one click showed more than one prompt');
  await app.click('#go'); await state(app, 'idle'); assert.equal(await app.innerText('#go'), 'Save course');
  await app.waitForTimeout(300); assert.equal(await app.getAttribute('body', 'data-state'), 'idle', 'started without a click');
  await app.evaluate(() => new Promise(r => { indexedDB.deleteDatabase('export').onsuccess = r; }));
  await app.close();
});

test('lessons and SCORM require confirming the risks, and the choice is not remembered', async () => {
  const app = await openApp();
  await folder(app);
  const box = app.locator('#inter'), risks = app.locator('#risks');
  assert.ok(!await box.isChecked(), 'on by default'); assert.ok(await risks.isHidden()); assert.match(await app.innerText('.risky'), /May affect your grades/);
  await box.click(); assert.match(await risks.innerText(), /time limit[^]*attempt[^]*cannot be undone/); assert.ok(!await box.isChecked(), 'turned on without confirmation');
  assert.equal(await app.evaluate(() => document.activeElement.id), 'risk-no');
  await app.click('#risk-no'); assert.ok(await risks.isHidden()); assert.ok(!await box.isChecked(), 'turned on after declining');
  await box.click(); await app.click('#risk-yes'); assert.ok(await risks.isHidden()); assert.ok(await box.isChecked());
  await box.click(); assert.ok(!await box.isChecked() && await risks.isHidden(), 'asked for confirmation to turn it off');
  await box.click(); await app.click('#risk-yes');
  await app.reload(); await ready(app); assert.ok(!await box.isChecked(), 'the choice was remembered');
  await box.click(); await app.click('#risk-yes');
  site.hits.length = 0;
  await begin(app); await state(app, 'done');
  assert.ok(site.hits.includes('/mod/lesson/view.php?id=3'));
  assert.ok(!site.hits.some(h => h.startsWith('/mod/lti/')));
  await app.close();
  site.hits.length = 0;
});

test('exports the course, and the copy works offline', async () => {
  const app = await openApp();
  await clear(app); await folder(app);
  const top = () => app.evaluate(() => ['#from svg', '#to svg', '#go'].map(s => document.querySelector(s).getBoundingClientRect().top)), before = await top();
  await app.click('#go'); await state(app, 'run'); assert.deepEqual(await top(), before, 'the illustrations or the button moved when the export started');
  await state(app, 'done'); assert.deepEqual(await top(), before, 'the illustrations or the button moved when the export ended');
  const out = path.join(tmp, 'copy'), report = await outcome(app);
  assert.match(report, /falta\.pdfNo longer available/);
  assert.equal(await opens(app), 'My courses / Curso de prueba'); assert.match(report, /^4 items are missing\n\d+ pages\n2 files/);
  assert.equal(await app.innerText('#go'), 'Open'); assert.equal(await app.evaluate(() => document.activeElement.id), 'head');
  const [missing, left] = await app.locator('#results .part').all();
  assert.ok(await missing.locator('li').first().isVisible(), 'the missing items are not visible'); assert.ok(!await left.locator('li').first().isVisible(), 'the other section is not collapsed');
  await left.locator('summary').click(); assert.ok(await left.locator('li').first().isVisible());
  const files = await save(app, out);
  await app.close();
  const dir = path.join(out, 'Curso de prueba');

  const guide = files.find(f => /^files\/01 - Tema 1\/Guía\.pdf$/.test(f));
  assert.ok(guide, `the file is not in its section folder, got ${files.filter(f => f.startsWith('files/'))}`);
  assert.deepEqual(fs.readFileSync(path.join(dir, guide)), PDF);
  assert.ok(files.includes('pages/page-1.html') && files.includes('pages/quiz-6.html'));
  assert.ok(!files.includes('pages/page-5.html'), 'a page of another course was saved');

  for (const bad of ['/login/logout', '/mod/quiz/startattempt', '/mod/lti/', '/mod/someplugin/', '/user/view']) assert.ok(!site.hits.some(h => h.startsWith(bad)), `opened ${bad}`);
  for (const f of files.filter(f => /\.(html|css|json)$/.test(f))) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /SECRET1|TOKEN1|javascript:window\.hacked=1">abrir/, `${f} contains a secret or script`);

  assert.ok(!files.includes('report.html'));
  for (const item of ['falta.pdf', 'lesson/view.php?id=3', 'someplugin/view.php?id=8', 'lti/launch.php?id=77']) assert.ok(report.includes(item), `${item} is not reported as missing`);
  const pages = files.filter(f => f.endsWith('.html')).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join();
  for (const link of ['lti/view.php?id=7', 'https://example.org/lectura']) { assert.ok(!report.includes(link), `${link} is reported as missing`); assert.ok(pages.includes(link), `${link} is not in the copy`); }

  assert.ok(!/view\.php\?id=51|libro\.png/.test(report), 'reported a site page or an image that was saved');
  assert.ok(!site.hits.includes('/mod/page/view.php?id=50'), 'opened a page from the site menu');
  assert.ok(!site.hits.some(h => h.startsWith('/mod/lesson/')), 'opened a lesson directly or through a redirect');
  assert.deepEqual(site.hits.filter(h => /^\/(lib\/ajax|r\.php)\//.test(h)).map(h => h.split('info=')[1]), ['core_courseformat_get_state'], 'a page changed something in Moodle');
  assert.equal(site.hits.filter(h => h === '/mod/quiz/view.php?id=6').length, 1, 'opened a page more than once');
  assert.ok(site.fetched.length > 5 && !site.fetched.some(h => h.startsWith('/mod/url/view.php?id=99')), 'requested a page disguised as an image');
  assert.ok(!files.some(f => f.startsWith('pages/lesson')), 'saved a lesson reached by a redirect');

  const viewer = await chromium.launch();
  try {
    const page = await (await viewer.newContext({ offline: true })).newPage();
    const broken = [];
    page.on('requestfailed', r => broken.push(r.url()));
    page.on('pageerror', e => broken.push(e.message));
    for (const f of files.filter(f => f !== 'pages/page-9.html' && /^(index|pages\/.*)\.html$/.test(f))) {
      await page.goto(pathToFileURL(path.join(dir, f)).href);
      assert.equal(await page.locator('#courseindex .courseindex-link').count(), 2, `no course index in ${f}`);
      assert.equal(await page.getByText('TOUR').count(), 0, `tour popup in ${f}`);
      for (const href of await page.$$eval('a[href]', a => a.map(x => x.href))) {
        if (href.startsWith('file:') && !fs.existsSync(fileURLToPath(href.split('#')[0]))) broken.push(`${f} -> ${href}`);
      }
    }
    await page.goto(pathToFileURL(path.join(dir, 'pages/page-9.html')).href);
    await page.locator('#evil text').click(); await page.waitForTimeout(300);
    assert.ok(!await page.evaluate(() => window.hacked), 'a script from a course page ran in the copy');
    // A malicious page uploaded by a classmate, which tries to read the search index from predictable addresses
    const uploaded = path.join(dir, path.dirname(guide), 'entrega.html');
    fs.writeFileSync(uploaded, `<title>nada</title>${['search.js', 'offline.js'].map(f => `<script src="../../assets/${f}"></script>`).join('')}<script>onmessage = () => { document.title = 'todo'; }; if (window.moSearch) document.title = 'todo'</script>${['index.html', 'assets/search.html', 'assets/'].map(f => `<iframe src="../../${f}"></iframe>`).join('')}`);
    await page.goto(pathToFileURL(uploaded).href); await page.waitForTimeout(500);
    for (const frame of page.frames().slice(1)) await frame.press('body', '/').catch(() => {});
    await page.waitForTimeout(500);
    assert.equal(await page.title(), 'nada', 'an uploaded page can read the whole course');
    broken.length = 0; // that page requests files that do not exist
    await page.goto(pathToFileURL(path.join(dir, 'index.html')).href);
    const content = page.locator('#c1'), toggle = page.locator('[data-for=sectiontoggler]');
    await toggle.click(); assert.ok(!await content.isVisible(), 'section did not collapse');
    await toggle.click(); assert.ok(await content.isVisible(), 'section did not expand');
    await page.locator('#mo-lens').click(); // search
    await page.keyboard.type('GUIA'); await page.waitForSelector('#mo-search a');
    assert.deepEqual(await page.$$eval('#mo-search a', a => a.map(x => decodeURIComponent(x.href).split('/').pop()).slice(0, 1)), ['Guía.pdf']);
    await page.fill('#mo-search input', 'gradiente'); // only inside the PDF, on its second page
    assert.match(await page.locator('#mo-search a').first().getAttribute('href'), /Gu%C3%ADa\.pdf#page=2$/);
    await page.fill('#mo-search input', 'dudas');
    assert.equal(await page.locator('#mo-search mark').first().innerText(), 'dudas');
    await page.keyboard.press('Enter'); await page.waitForURL(/course-overview/);
    const activities = path.join(dir, files.find(f => f.startsWith('pages/course-overview')));
    await page.goto(pathToFileURL(activities).href);
    const forum = page.getByText('Foro de dudas');
    assert.ok(!await forum.isVisible(), 'the panel was saved expanded');
    await page.locator('[href="#forum_overview"]').click(); assert.ok(await forum.isVisible(), 'the panel has no content');
    assert.equal(await page.getByText('Cargando').count(), 0, 'a panel still shows a loading indicator');
    assert.match(report, /Actividades \(quiz\)/);
    await page.goto(pathToFileURL(path.join(dir, 'pages/assign-14.html')).href);
    await page.locator('.expand_t1').click(); assert.ok(await page.getByText('Mi respuesta entera').isVisible(), 'the full answer is not visible');
    assert.ok(await page.getByText('Muy buen trabajo').isVisible(), 'the teacher\'s comments are missing');
    assert.ok((await page.locator('iframe.h5p-player').boundingBox()).height >= 200, 'the H5P activity is not visible');
    assert.deepEqual(await page.$$eval('.mo-embed', a => a.map(x => [x.textContent, x.href])), [['Clase grabada127.0.0.2', `${site.other}/embed/video`], ['Tema 3youtube.com', 'https://www.youtube.com/watch?v=abcdefghijk']]);
    await page.locator('#mo-lens').click();
    await page.fill('#mo-search input', '"buen, trabajo"'); await page.waitForSelector('#mo-search a'); assert.equal(await page.locator('#mo-search a').count(), 1);
    await page.fill('#mo-search input', 'insertar tabla'); assert.equal(await page.locator('#mo-search a').count(), 0, 'found the text of a button that is not in the copy');
    await page.goto(pathToFileURL(path.join(dir, 'pages/choicegroup-13.html')).href);
    assert.ok(await page.getByText('Compañera de equipo').isVisible(), 'the group members are not visible');
    assert.ok(await page.locator('input[type=radio]:checked:disabled').isVisible(), 'the selected group is not shown');
    assert.equal(await page.getByText('Mostrar miembros').count() + await page.locator('[type=submit]').count(), 0);
    await page.goto(pathToFileURL(path.join(dir, 'index.html')).href);
    await content.getByText('Apuntes').click();
    assert.match(page.url(), /pages\/page-1\.html$/);
    const words = await page.innerText('#region-main');
    assert.ok(/Perfil/.test(words) && /Tarea del profesor/.test(words), 'cleaning removed course content');
    assert.ok(!/Responder|Mensajes|Destacar/.test(words), 'controls that do not work offline were left');
    assert.equal(await page.locator('.columnleft, .blocks-pre').count(), 0, 'an empty column was left');
    assert.equal(await page.getByRole('link', { name: 'Perfil' }).count(), 0, 'a link to a user profile was left');
    const dark = () => page.evaluate(() => document.documentElement.classList.contains('mo-dark'));
    assert.equal(await dark(), false);
    await page.click('#mo-theme'); assert.equal(await dark(), true);
    await page.reload(); assert.equal(await dark(), true, 'the theme was not remembered');
    const index = () => page.locator('#indice').evaluate(d => d.classList.contains('show'));
    assert.equal(await index(), true);
    await page.click('[data-toggler]'); await page.reload(); assert.equal(await index(), false, 'the closed course index was not remembered');
    await page.click('[data-toggler]'); await page.reload(); assert.equal(await index(), true);
    await page.setViewportSize({ width: 400, height: 800 }); await page.reload(); assert.equal(await index(), false, 'the course index is open on a small screen');
    assert.deepEqual(await page.$$eval('img', a => a.map(i => i.naturalWidth)), [1, 1]);
    assert.deepEqual(broken, []);
  } finally { await viewer.close(); }
});

test('pauses when the session expires, resumes, and reuses saved files', async () => {
  const app = await openApp(); await clear(app);
  await begin(app); await state(app, 'done'); await app.reload();
  site.loggedIn = false; site.hits.length = 0;
  await app.evaluate(() => {
    window.told = []; document.hasFocus = () => false;
    window.Notification = class { static permission = 'granted'; constructor(title, o) { told.push(`${title}: ${o.body}`); } };
  });
  await app.evaluate(() => { window.said = []; new MutationObserver(() => said.push(document.getElementById('sum').textContent)).observe(document.getElementById('sum'), { childList: true }); });
  await begin(app); await state(app, 'login');
  assert.equal(await app.innerText('#head'), 'Your session has expired'); assert.equal(await app.innerText('#go'), 'Log in');
  const [tab] = await Promise.all([browser.waitForEvent('page'), app.click('#go')]); await tab.waitForLoadState();
  site.loggedIn = true; await enter(tab, site.root + '/course/view.php?id=7');
  assert.ok(await until(async () => await inFront(app) === 'exporter'), 'did not return to the export page');
  assert.ok(await until(() => tab.isClosed()), 'did not close the Moodle tab it opened'); await state(app, 'done');
  const told = await app.evaluate(() => told);
  assert.equal(told.length, 2); assert.match(told[0], /session has expired/); assert.match(told[1], /: 4 items are missing$/);
  const said = (await app.evaluate(() => said)).filter(x => x && !x.endsWith('index.html'));
  assert.equal(said.at(-1).replaceAll('\u00a0', ' '), '2 files'); assert.ok(!said.some(x => /new/.test(x)), `counted existing files as new: ${said}`);
  const { files, reused, mb } = await latest(app); assert.deepEqual([files, reused, mb], [2, 2, 0]);
  await app.close();
});

test('returns immediately after login even if the page never finishes loading, and only closes a Moodle tab', async () => {
  for (const [sso, goes] of [[false, true], [true, true], [false, false]]) {
    const app = await openApp(); await clear(app); site.loggedIn = false; site.sso = sso;
    await begin(app); await state(app, 'login');
    const [tab] = await Promise.all([browser.waitForEvent('page'), app.click('#go')]); await tab.waitForLoadState();
    await app.waitForTimeout(1000); assert.notEqual(await inFront(app), 'exporter', 'returned before the login');
    if (!goes) await tab.goto('about:blank');
    site.loggedIn = true; site.sso = false;
    if (goes) await enter(tab, site.root + '/my/lento.php'); else await app.evaluate(() => window.dispatchEvent(new Event('focus')));
    assert.ok(await until(async () => await inFront(app) === 'exporter'), 'did not return to the export page');
    if (goes) assert.ok(await until(() => tab.isClosed()), 'did not close the Moodle tab it opened'); else { await app.waitForTimeout(500); assert.ok(!tab.isClosed(), 'closed a tab that shows another site'); await tab.close(); }
    await app.waitForTimeout(700); await app.click('#go'); await state(app, 'fail'); await app.close();
  }
});

test('distinguishes a login on another site from a lost connection', async () => {
  site.loggedIn = false; site.sso = true;
  const app = await openApp();
  await begin(app); await state(app, 'login');
  site.loggedIn = true; site.sso = false;
  await app.evaluate(() => window.dispatchEvent(new Event('focus')));
  await state(app, 'run'); await app.waitForTimeout(700); await app.click('#go'); await state(app, 'fail');
  await app.close();
});

test('does not touch a folder it did not create', async () => {
  const app = await openApp();
  await app.evaluate(async () => {
    const top = await navigator.storage.getDirectory();
    await top.removeEntry('Curso de prueba', { recursive: true }).catch(() => {});
    const w = await (await (await top.getDirectoryHandle('Curso de prueba', { create: true })).getFileHandle('index.html', { create: true })).createWritable();
    await w.write('mine'); await w.close();
  });
  await begin(app); await state(app, 'done');
  assert.equal(await opens(app), 'My courses / Curso de prueba (2)');
  assert.equal(await app.evaluate(async () => (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Curso de prueba')).getFileHandle('index.html')).getFile()).text()), 'mine');
  await app.close();
});


test('recovers automatically from errors, stalled connections and an overloaded server', async () => {
  const app = await openApp(); await clear(app);
  site.trouble = {
    '/mod/page/view.php?id=1': [500, 500, 500],             // fails until everything else has been processed
    '/mod/quiz/view.php?id=6': ['hold'],                    // the tab still shows another page
    '/pluginfile.php/2/mod_resource/content/1/Gu%C3%ADa.pdf': ['cut'],
    '/pluginfile.php/1/mod_page/content/1/foto.png': ['hold'],
    '/course/view.php?id=7': [503],
  };
  await begin(app); await state(app, 'offline');
  assert.match(await app.title(), /^⚠ /);
  await app.click('#go'); await state(app, 'done');
  assert.match(await app.title(), /^✓ /);
  for (const box of await app.$$eval('main svg:not(.tile, #corner svg)', all => all.filter(i => i.checkVisibility()).map(i => i.getBoundingClientRect().width))) assert.ok(box > 0 && box < 30, `an icon is ${box} px wide`);
  const files = await save(app, path.join(tmp, 'recovered'));
  const dir = path.join(tmp, 'recovered', 'Curso de prueba'), report = await outcome(app);
  for (const f of ['pages/quiz-6.html', 'files/01 - Tema 1/Guía.pdf']) assert.ok(files.includes(f), `${f} is missing: ${report}\n${files.join('\n')}`);
  assert.ok(files.includes('pages/page-1.html'));
  assert.match(fs.readFileSync(path.join(dir, 'pages/quiz-6.html'), 'utf8'), /<h1>Test<\/h1>/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'files/01 - Tema 1/Guía.pdf')), PDF);
  assert.ok(!/page\/view\.php\?id=1$|foto\.png|resource/m.test(report), 'reported an item that was eventually saved');
  assert.ok(Object.values(site.trouble).every(l => !l.length), 'a simulated problem was never triggered');
  await app.close();
});

test('does not mistake a slow page for the blocked page its tab showed before', async () => {
  const app = await openApp(); await clear(app);
  const other = ['/mod/choicegroup/view.php?id=13', '/mod/assign/view.php?id=14', '/mod/page/view.php?id=9']; // keep the other tabs busy
  site.trouble = { ...Object.fromEntries(other.map(p => [p, ['hold']])), '/mod/url/view.php?id=11&forceview=1': [undefined, undefined, 'hold'] }; // requested twice, then opened in a tab after the page that redirects to a lesson
  await begin(app); await state(app, 'done');
  assert.ok(Object.values(site.trouble).every(l => !l.length), 'a simulated problem was never triggered');
  const report = await outcome(app), files = await save(app, path.join(tmp, 'slow'));
  for (const f of ['url-11', 'page-9', 'assign-14', 'choicegroup-13']) assert.ok(files.includes(`pages/${f}.html`), `${f} is missing: ${report}`);
  await app.close();
});

test('stops when the disk is full instead of failing file by file', async () => {
  const app = await openApp(); await clear(app);
  await app.evaluate(() => {
    const real = FileSystemFileHandle.prototype.createWritable; let left = 1;
    FileSystemFileHandle.prototype.createWritable = function () { if (left-- > 0) return real.call(this); throw new DOMException('x', 'QuotaExceededError'); };
  });
  await begin(app); await state(app, 'fail');
  assert.match(await app.innerText('#now'), /disk/); assert.equal(await app.innerText('#go'), 'Try again');
  await app.close();
});

test('stopping while pages are being written still completes them', async () => {
  const app = await openApp(); await clear(app);
  site.trouble = { '/theme/image.php/bg': ['hold', 'hold', 'hold'] };
  await begin(app);
  await second(app);
  await app.click('#go'); await state(app, 'fail');
  site.trouble = {};
  const files = await save(app, path.join(tmp, 'hurried')), dir = path.join(tmp, 'hurried', 'Curso de prueba');
  assert.ok(files.includes('pages/page-1.html') && files.includes('pages/quiz-6.html'), `got ${files}`);
  assert.match(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), /href="pages\/page-1\.html"/);
  const css = files.filter(f => /^assets\/all.*\.css$/.test(f)); assert.ok(css.length);
  for (const f of css) assert.match(fs.readFileSync(path.join(dir, f), 'utf8'), /\.collapse:not/);
  await app.close();
});

test('stopping leaves a working copy, and never replaces a complete one', async () => {
  const app = await openApp(); await clear(app);
  site.trouble = { '/mod/quiz/view.php?id=6': ['hold', 'hold', 'hold'] };
  await begin(app); await state(app, 'run');
  await saved(app, 3);
  await app.click('#go'); await state(app, 'fail');
  const files = await save(app, path.join(tmp, 'partial'));
  assert.ok(files.includes('index.html') && files.includes('assets/offline.js'), `got ${files}`);
  assert.match(await outcome(app), /quiz\/view\.php\?id=6/); assert.match(await outcome(app), /^Incomplete copy\n/); assert.equal(await app.innerText('#go'), 'Continue');
  await app.close();

  site.trouble = {};
  const again = await openApp();
  await begin(again); await state(again, 'done');
  const index = () => again.evaluate(async () => (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Curso de prueba')).getFileHandle('index.html')).getFile()).lastModified);
  const before = await index();
  await again.reload();
  site.trouble = { '/mod/quiz/view.php?id=6': ['hold', 'hold', 'hold'] };
  await begin(again); await state(again, 'run');
  await saved(again, 3);
  await again.click('#go'); await state(again, 'fail'); assert.match(await outcome(again), /^Stopped\n/);
  assert.equal(await index(), before);
  site.trouble = {};
  await again.close();
});

test('exports several courses, continues after an inaccessible one, and lists them', async () => {
  const tab = await browser.newPage(); await tab.goto(`${site.root}/my/courses.php`);
  const finder = await openApp({ query: { error: 'not-moodle' } }); await ready(finder);
  const query = Object.fromEntries(new URL(finder.url()).searchParams);
  assert.doesNotMatch(finder.url(), /cerrado/, 'the URL exposes course names to the browser history');
  query.list = JSON.parse(await finder.evaluate(() => sessionStorage.list)).courses; await finder.close();
  await tab.close();
  assert.deepEqual(query.list, [['7', 'Curso de prueba'], ['8', 'Otro & curso'], ['9', 'Curso cerrado']]);

  const app = await openApp({ query }); await clear(app);
  await folder(app); assert.ok(await app.locator('#go').isDisabled(), 'the button is enabled without a selection');
  await app.click('#all');
  assert.equal(await app.locator('#list input:checked').count(), 3);
  await folder(app);
  await app.evaluate(() => { // record every change of the headline and of each course's progress bars
    window.heads = new Set(); window.bars = {};
    new MutationObserver(() => {
      const row = document.querySelector('.live'); if (!row) return;
      heads.add(document.getElementById('head').textContent);
      (bars[row.querySelector('b').textContent] ||= []).push([...row.querySelectorAll('#steps li')].map(li => parseFloat(li.style.getPropertyValue('--p')) || 0));
    }).observe(document.querySelector('main'), { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
  });
  await app.click('#go'); await state(app, 'fail');
  const { heads, bars } = await app.evaluate(() => ({ heads: [...window.heads], bars: window.bars }));
  assert.deepEqual(heads, ['Saving course 1 of 3', 'Saving course 2 of 3', 'Saving course 3 of 3']);
  assert.deepEqual(Object.keys(bars), ['Curso de prueba', 'Otro & curso', 'Curso cerrado']);
  for (const [name, all] of Object.entries(bars)) assert.ok(all.every((b, i) => !i || b.every((p, n) => p >= all[i - 1][n])), `a progress bar of ${name} moved backwards: ${JSON.stringify(all)}`);
  assert.equal(await app.locator('#results #steps').count(), 0, 'the stages are still shown at the end');
  const rows = await app.locator('#results > *').allInnerTexts();
  assert.equal(await opens(app), 'My courses'); assert.equal(await app.innerText('#head'), '2 courses are incomplete');
  assert.equal(rows.length, 3); assert.match(rows[0], /^Curso de prueba\n/); assert.match(rows[2], /^Curso cerrado\n+You no longer/);
  assert.match(app.url(), /pick=9/);
  site.hits.length = 0; await app.click('#go'); await app.waitForFunction(() => document.body.dataset.state === 'fail' && !document.getElementById('now').hidden);
  assert.ok(!site.hits.some(h => h.startsWith('/mod/')), 'exported courses again that were already saved'); assert.match(await app.innerText('#now'), /no longer/);

  const out = path.join(tmp, 'several'); await save(app, out); await app.close();
  const viewer = await chromium.launch();
  try {
    const page = await (await viewer.newContext({ offline: true })).newPage();
    await page.goto(pathToFileURL(path.join(out, 'Moodle.html')).href);
    assert.equal(await page.locator('a').count(), 2);
    const back = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor), before = await back();
    await page.click('#theme'); assert.notEqual(await back(), before, 'the theme switch does not work on the course list');
    await page.locator('#mo-lens').click(); await page.keyboard.type('gradiente');
    await page.waitForSelector('#mo-search a');
    assert.match(await page.locator('#mo-search a').first().getAttribute('href'), /^Curso%20de%20prueba\/files\/.*#page=2$/);
    assert.match(await page.locator('#mo-search a').first().innerText(), /Guía\.pdf/);
    await page.keyboard.press('Escape');
    await page.locator('li a', { hasText: 'Otro & curso' }).click();
    assert.equal(await page.locator('h1').innerText(), 'Otro & curso');
  } finally { await viewer.close(); }
});

test('exports a course that redirects to its only activity', async () => {
  const app = await openApp({ query: { root: site.root, course: '12', name: 'x' } }); await clear(app);
  await begin(app); await state(app, 'done');
  const files = await save(app, path.join(tmp, 'single'));
  assert.ok(files.includes('index.html') && !files.some(f => f.startsWith('pages/forum')), `got ${files}`);
  assert.equal(site.fetched.filter(h => h.startsWith('/callado/')).length, 6, 'kept sending requests to an unresponsive site');
  const at = path.join(tmp, 'single', 'Curso de un foro'), index = () => fs.readFileSync(path.join(at, 'index.html'), 'utf8');
  assert.match(index(), /href="index\.html">Foro/);
  assert.ok(index().includes(`href="${site.other}/fuera/apuntes.pdf"`), 'the link to another site is missing');
  // However the teacher configured each item, a click opens its content in the same tab
  const link = n => index().match(new RegExp(`<a [^>]*href="([^"]+)"[^>]*>m${n}<`))[1];
  assert.match(link(123), /^files\/.*ventana\.pdf$/); assert.match(link(124), /^files\/.*dentro\.pdf$/); assert.equal(link(126), 'https://www.youtube.com/watch?v=abcdefghijk');
  assert.equal(link(125), 'pages/resource-125.html', 'the teacher\'s description is missing'); assert.match(fs.readFileSync(path.join(at, link(125)), 'utf8'), /apartado 2[^]*href="\.\.\/files\/.*explicado\.pdf"/);
  assert.ok(!files.some(f => /resource-12[34]|url-126/.test(f)), 'saved a page that only links to its content'); assert.doesNotMatch(index(), / target=/);
  await app.close();

  // Export again, including external files
  const more = await openApp({ query: { root: site.root, course: '12', name: 'x' } });
  await more.evaluate(() => { chrome.permissions.contains = async () => true; chrome.permissions.remove = async () => true; });
  await more.locator('label:has(#ext)').click(); await begin(more); await state(more, 'done');
  const now = await save(more, path.join(tmp, 'single'));
  assert.ok(now.some(f => /^files\/.+\/Tema- repaso\.pdf$/.test(f)), `got ${now.filter(f => f.startsWith('files'))}`);
  assert.match(index(), /href="files\/[^"]+\/Tema-%20repaso\.pdf"/);
  const report = await outcome(more);
  assert.equal(await more.evaluate(() => localStorage.others), '');
  await more.evaluate(() => localStorage.removeItem('others'));
  assert.ok(report.includes('privado.pdf') && !report.includes('apuntes.pdf'), 'the report does not match what was saved');
  await more.close();
});

test('remembers the files already saved if the export page is closed during an export', async () => {
  const app = await openApp(); await clear(app);
  site.trouble = { '/mod/quiz/view.php?id=6': ['hold', 'hold', 'hold'] };
  await begin(app); await saved(app, 3, 2);
  await app.waitForTimeout(500);
  await app.close({ runBeforeUnload: false });
  site.trouble = {};
  for (let i = 0; (await worker.evaluate(() => chrome.tabGroups.query({}))).length; i++) { assert.ok(i < 20, 'the export tabs were not closed'); await new Promise(r => setTimeout(r, 250)); }
  const again = await openApp();
  await begin(again); await state(again, 'done');
  const { files, reused, mb } = await latest(again); assert.deepEqual([files, reused, mb], [2, 2, 0]);
  const got = await again.evaluate(async () => JSON.parse(await (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Curso de prueba')).getFileHandle('export-data.json')).getFile()).text()).complete);
  assert.equal(got, true);
  await again.close();
});

test('downloads only what changed, and reports what is new', async () => {
  const app = await openApp(); await clear(app);
  await begin(app); await state(app, 'done');
  assert.equal(await app.locator('#results .new').count(), 0, 'a first export reported new items');
  await app.reload(); site.hits.length = 0; site.version = 2;
  await begin(app); await state(app, 'done');
  site.version = 1;
  assert.deepEqual(await app.locator('#results .new').evaluateAll(all => all.map(s => s.textContent.trim())), ['New2']);
  assert.deepEqual(await app.locator('.part:has(.new) li').evaluateAll(all => all.map(l => !!l.querySelector('.mark'))), [false, true], 'does not distinguish new items from updated ones');
  const news = await app.locator('.part:has(.new) li').allTextContents();
  assert.ok(/^(Repaso|12)/.test(news[0]) && news[1] === 'notas.pdfTema 1Updated', `new: ${news}`);
  const out = path.join(tmp, 'again'), files = await save(app, out); await app.close();
  assert.equal(fs.readFileSync(path.join(out, 'Curso de prueba', files.find(f => /notas\.pdf$/.test(f))), 'utf8'), 'v2');
});

test('reuses files from a server that compresses responses, and when the copy itself is chosen as the folder', async () => {
  site.compressed = true;
  const app = await openApp(); await clear(app);
  await begin(app); await state(app, 'done');
  assert.equal((await latest(app)).reused, 0, 'reused files in a first export');
  const pick = name => app.evaluate(async name => { const top = await navigator.storage.getDirectory(); window.showDirectoryPicker = async () => name ? top.getDirectoryHandle(name, { create: true }) : top; }, name);
  for (const name of ['', 'Curso de prueba']) {
    await app.evaluate(() => new Promise(r => { const q = indexedDB.deleteDatabase('export'); q.onsuccess = q.onblocked = r; }));
    await app.reload(); await pick(name); site.hits.length = 0;
    await begin(app); await state(app, 'done');
    const { files, reused } = await latest(app); assert.deepEqual([files, reused], [2, 2], `chose "${name}"`);
    assert.equal(await opens(app), name || 'My courses / Curso de prueba');
    assert.equal(await app.locator('#results .new').count(), 0); assert.match(await outcome(app), /Nothing new since/);
  }
  site.compressed = false;
  assert.deepEqual(await app.evaluate(async () => { const top = await navigator.storage.getDirectory(), out = []; for await (const n of (await top.getDirectoryHandle('Curso de prueba')).keys()) out.push(n); return out.filter(n => /curso/i.test(n)); }), [], 'created a copy inside the copy');
  await app.close();
});

test('uses a subfolder if the folder has other files, and rejects the copy of another course', async () => {
  const app = await openApp(); await clear(app);
  await app.evaluate(() => new Promise(r => { const q = indexedDB.deleteDatabase('export'); q.onsuccess = q.onblocked = r; })); await app.reload();
  await app.evaluate(async () => {
    const top = await navigator.storage.getDirectory(), mine = await top.getDirectoryHandle('Cosas', { create: true });
    await mine.getDirectoryHandle('Fotos', { create: true });
    const w = await (await (await top.getDirectoryHandle('Otra copia', { create: true })).getFileHandle('export-data.json', { create: true })).createWritable();
    await w.write('{"course":"https://example.com/course/view.php?id=1"}'); await w.close();
    window.showDirectoryPicker = async () => top.getDirectoryHandle('Otra copia');
  });
  await state(app, 'folder'); await app.click('#go'); await app.waitForFunction(() => /Otra copia/.test(document.getElementById('hint').textContent)); assert.equal(await app.getAttribute('body', 'data-state'), 'folder');
  await app.evaluate(() => { window.showDirectoryPicker = async () => { throw new DOMException('', 'AbortError'); }; });
  await app.click('#go'); await app.waitForFunction(() => /browser/.test(document.getElementById('hint').textContent));
  await app.evaluate(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Cosas'); });
  await begin(app); await state(app, 'done');
  assert.equal(await app.innerText('#place-name'), 'Moodle'); assert.equal(await opens(app), 'Moodle / Curso de prueba');
  assert.ok(await app.evaluate(async () => (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Cosas')).getDirectoryHandle('Moodle')).getDirectoryHandle('Curso de prueba').then(() => true)));
  await app.evaluate(() => new Promise(r => { const q = indexedDB.deleteDatabase('export'); q.onsuccess = q.onblocked = r; }));
  await app.close();
});

test('does not follow a redirect to a blocked activity, and explains why', async () => {
  const app = await openApp({ query: { root: site.root, course: '20', name: 'x' } }); await clear(app); site.hits.length = 0;
  await begin(app); await state(app, 'fail');
  assert.match(await app.innerText('#now'), /outside the course/);
  assert.ok(!site.hits.some(h => h.startsWith('/mod/')), `opened ${site.hits}`);
  assert.ok(await until(() => app.evaluate(async () => !(await chrome.declarativeNetRequest.getSessionRules()).length)), 'did not remove its request rules'); // including those of interrupted exports
  await app.close();
});

test('explains when access to the course or the folder is denied', async () => {
  const app = await openApp(); await clear(app);
  await begin(app); await state(app, 'done'); await app.reload(); await state(app, 'idle'); // the folder is already chosen
  await app.evaluate(() => { FileSystemHandle.prototype.requestPermission = async () => 'denied'; });
  await app.click('#go'); await app.waitForFunction(() => /required to save/.test(document.getElementById('hint').textContent));
  await app.evaluate(() => { chrome.permissions.contains = async () => false; chrome.permissions.request = async () => false; });
  await app.click('#go'); await app.waitForFunction(() => /required to read/.test(document.getElementById('hint').textContent));
  assert.equal(await app.getAttribute('body', 'data-state'), 'idle');
  // The first prompt was open for too long, so the browser does not allow the second
  await app.evaluate(() => { chrome.permissions.request = async () => true; FileSystemHandle.prototype.requestPermission = async () => { throw new DOMException('User activation is required to request permissions.', 'SecurityError'); }; });
  await app.click('#go'); await app.waitForFunction(() => /click again/.test(document.getElementById('hint').textContent));
  assert.equal(await app.getAttribute('body', 'data-state'), 'idle'); assert.ok(await app.locator('#go').isEnabled());
  await app.close();
});

test('missing items can be retried from the results, and a complete course only shows that it was saved', async () => {
  const list = [['7', 'Curso de prueba'], ['8', 'Otro & curso']];
  const app = await openApp({ query: { root: site.root, pick: '7,8', list } }); await clear(app);
  await begin(app); await state(app, 'done');
  assert.equal(await app.innerText('#head'), '1 course is incomplete'); // the other is complete
  const [seven, eight] = await app.locator('#results > *').all();
  assert.match(await seven.locator('summary').first().innerText(), /Curso de prueba\s+4 items are missing$/); assert.doesNotMatch(await eight.innerText(), /missing/);
  await seven.locator('summary').first().click(); site.hits.length = 0;
  await seven.locator('.part > button').click(); await state(app, 'run'); await state(app, 'done');
  assert.ok(!site.hits.some(h => h.includes('course/view.php?id=8')), 'also exported the other course');
  assert.deepEqual(await app.locator('#results > * > summary b').allInnerTexts(), ['Curso de prueba']);
  await app.close();
  const other = await openApp({ query: { root: site.root, course: '8', name: 'Otro & curso' } });
  await other.evaluate(() => localStorage.removeItem('history')); await clear(other);
  await begin(other); await state(other, 'done'); assert.equal(await other.innerText('#head'), 'Course saved');
  await other.reload();
  await begin(other); await state(other, 'done'); assert.match(await other.innerText('#head'), /^Nothing new since/);
  await other.close();
});

test('revokes access to all sites however the export ends', async () => {
  const app = await openApp(); await clear(app); await folder(app);
  await app.evaluate(() => { window.removed = 0; let all = false;
    chrome.permissions.contains = async () => all; chrome.permissions.request = async o => { window.asked = o.origins; return all = true; }; chrome.permissions.remove = async () => { all = false; window.removed++; return true; };
    window.showDirectoryPicker = async () => { throw new DOMException('', 'AbortError'); }; });
  await app.locator('label:has(#ext)').click(); await begin(app);
  await app.waitForFunction(() => window.removed === 1);
  assert.ok((await app.evaluate(() => window.asked)).includes('http://127.0.0.1/*'), 'access to Moodle would be revoked with the rest');
  await app.evaluate(() => localStorage.removeItem('others')); await app.close();
});

test('includes external files by default, and saves the course without them if access is declined', async () => {
  const app = await openApp(); await clear(app); await folder(app);
  await app.addInitScript(() => { if (sessionStorage.fresh) { delete sessionStorage.fresh; localStorage.removeItem('others'); } });
  await app.evaluate(() => { sessionStorage.fresh = 1; }); await app.reload(); await state(app, 'idle');
  assert.ok(await app.isChecked('#ext'), 'off by default');
  await app.evaluate(() => { window.asked = []; chrome.permissions.request = async o => { window.asked.push(o.origins); return false; }; });
  await begin(app); await state(app, 'done');
  assert.deepEqual(await app.evaluate(() => window.asked), [['http://*/*', 'https://*/*', 'http://127.0.0.1/*']], 'requested access it already has');
  await app.reload(); await state(app, 'idle');
  assert.ok(!await app.isChecked('#ext'), 'the declined option was not turned off');
  await app.close();
});

test('clicking the icon opens the course, without exposing other course names in the URL', async () => {
  const tab = await browser.newPage(); await tab.goto(`${site.root}/course/view.php?id=7`); await tab.bringToFront();
  const opened = browser.waitForEvent('page');
  await worker.evaluate(async () => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); chrome.action.onClicked.dispatch(t); });
  const app = await opened; await ready(app);
  assert.match(app.url(), /course=7/); assert.doesNotMatch(decodeURIComponent(app.url()), /cerrado|Otro/);
  assert.equal(await app.evaluate(() => JSON.parse(sessionStorage.list).courses.length), 3);
  await app.reload(); await ready(app); 
  assert.equal(await app.locator('#list label').count(), 3, 'the course list was lost on reload');
  await app.close(); await tab.close();
});

test('long lists can be expanded and never scroll on their own', async () => {
  const app = await openApp(); await ready(app);
  await app.evaluate(() => {
    const root = new URLSearchParams(location.search).get('root'), names = Array.from({ length: 12 }, (_, i) => [String(i + 1), 'Curso ' + (i + 1)]);
    sessionStorage.list = JSON.stringify({ root, courses: names });
    localStorage.kept = localStorage.history || '[]';
    localStorage.history = JSON.stringify([...names, names[0]].map(([id, name], i) => ({ root, id, name, date: '2026-12-20T09:00:00Z', folder: 'Moodle', partial: i === 12 })));
  });
  const url = new URL(app.url()); url.searchParams.delete('course'); url.searchParams.delete('name');
  await app.goto(url.href); await ready(app);
  const picked = () => app.innerText('#picked'), all = app.locator('#all'), inSight = () => app.locator('#go').evaluate(e => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; });
  assert.ok(await app.locator('#list label').last().isVisible()); assert.equal(await picked(), '0 of 12 selected');
  await app.locator('#list input').nth(11).click(); assert.equal(await picked(), '1 of 12 selected'); assert.equal(await all.innerText(), 'Select all');
  await app.locator('#list label').last().scrollIntoViewIfNeeded(); assert.ok(await inSight(), 'the main button is not visible');
  await all.click(); assert.equal(await picked(), '12 of 12 selected'); assert.equal(await all.innerText(), 'Clear'); await all.click(); assert.equal(await picked(), '0 of 12 selected');
  assert.ok(await app.locator('#list').evaluate(e => e.scrollHeight <= e.clientHeight + 1), 'the list has its own scrollbar');
  await app.goto(url.href.replace(/\?.*/, '?error=not-moodle')); await state(app, 'none'); // the history is shown here
  await app.click('#history summary');
  const rows = app.locator('#entries li:visible'); assert.equal(await rows.count(), 8);
  await app.click('#history .text >> nth=0'); assert.equal(await rows.count(), 12, 'a course is listed twice');
  assert.ok(await app.locator('#entries').evaluateAll(a => a.every(e => e.scrollHeight <= e.clientHeight + 1)), 'a list has its own scrollbar');
  await app.evaluate(() => { localStorage.history = localStorage.kept; delete localStorage.kept; }); await app.close();
});

test('keeps a history that can restart an export and can be cleared', async () => {
  const app = await openApp(); await clear(app);
  await app.evaluate(async () => { // a copy saved before the history existed
    localStorage.removeItem('history');
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Antiguo', { create: true });
    for (const [name, text] of [['index.html', 'x'], ['export-data.json', '{"course":"https://example.com/m/course/view.php?id=3","title":"Antiguo","date":"2020-01-02T10:00:00Z"}']]) { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close(); }
  });
  await begin(app); await state(app, 'done');
  await app.evaluate(root => { sessionStorage.list = JSON.stringify({ root, courses: [['7', 'Curso de prueba'], ['8', 'Otro']] }); }, site.root);
  await app.goto(app.url().replace(/&course=7.*/, ''));
  await ready(app);
  assert.equal(await app.locator('#list time').count(), 1, 'the list does not show which courses were saved');
  await app.goto(app.url().replace(/\?.*/, '?error=not-moodle')); await state(app, 'none'); await app.click('#history summary');
  assert.deepEqual(await app.locator('#entries b').allInnerTexts(), ['Curso de prueba', 'Antiguo']);
  await app.locator('#entries button').first().click(); await app.waitForURL(/course=7/); await ready(app);
  assert.deepEqual(await chose(app), ['Curso de prueba']);
  await app.goto(app.url().replace(/\?.*/, '?error=not-moodle')); await state(app, 'none'); await app.click('#history summary'); await app.click('#forget');
  assert.ok(await app.locator('#history').isHidden(), 'shows an empty history');
  await app.close();
});

test('saves a file under a shorter path if its path is too long', async () => {
  const app = await openApp(); await clear(app);
  await app.evaluate(() => {
    const real = FileSystemFileHandle.prototype.createWritable, find = FileSystemDirectoryHandle.prototype.getFileHandle;
    FileSystemDirectoryHandle.prototype.getFileHandle = async function (...a) { const h = await find.apply(this, a); h.where = this.name; return h; };
    FileSystemFileHandle.prototype.createWritable = function () { if (this.name === 'notas.pdf' && this.where === 'Apuntes') throw new DOMException('x', 'NotFoundError'); return real.call(this); };
  });
  await begin(app); await state(app, 'done');
  const out = path.join(tmp, 'short'), files = await save(app, out); await app.close();
  const notes = files.find(f => /notas\.pdf$/.test(f));
  assert.ok(notes && !notes.includes('Apuntes'), `got ${files.filter(f => f.startsWith('files'))}`);
  assert.ok(fs.readFileSync(path.join(out, 'Curso de prueba/pages/page-1.html'), 'utf8').includes(notes.split('/').map(encodeURIComponent).join('/')), 'the link does not use the shorter path');
});

test('switches between light and dark mode', async () => {
  const app = await openApp();
  await app.emulateMedia({ colorScheme: 'dark' });
  const back = p => p.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const dark = await back(app);
  await app.click('#theme');
  const light = await back(app);
  assert.notEqual(light, dark);
  await app.reload(); assert.equal(await back(app), light, 'the choice was not remembered');
  await app.evaluate(() => localStorage.removeItem('theme'));
  await app.close();
});

const text = (app, name) => app.evaluate(async name => { let at = await navigator.storage.getDirectory(); const p = name.split('/'); for (const d of p.slice(0, -1)) at = await at.getDirectoryHandle(d); return (await (await at.getFileHandle(p.at(-1))).getFile()).text(); }, name);

test('exporting again keeps files with the same name separate, and does not report unchanged web pages', async () => {
  site.web = 1; const app = await openApp(); await clear(app);
  await begin(app); await state(app, 'done');
  site.twin = true; await app.reload(); await begin(app); await state(app, 'done');
  assert.deepEqual(await app.locator('.part:has(.new) li').allTextContents(), ['Guía (2).pdfTema 1'], 'reported the wrong new files');
  assert.equal(await text(app, 'Curso de prueba/files/01 - Tema 1/Guía (2).pdf'), 'otra');
  assert.ok((await text(app, 'Curso de prueba/files/01 - Tema 1/Guía.pdf')).startsWith('%PDF'));
  const index = await text(app, 'Curso de prueba/index.html');
  assert.ok(index.includes('Gu%C3%ADa.pdf"') && index.includes('Gu%C3%ADa%20(2).pdf"'), 'both links open the same file');
  site.web = 2; await app.reload(); await begin(app); await state(app, 'done');
  assert.match(await app.locator('.part:has(.new) li', { hasText: 'Updated' }).allTextContents().then(all => all.join()), /web\.html/);
  site.web = site.twin = 0; await app.close();
});

test('items downloaded by a stopped export are still reported as new', async () => {
  const app = await openApp(); await clear(app);
  await begin(app); await state(app, 'done');
  await app.reload(); site.version = 2; site.trouble = { '/mod/quiz/view.php?id=6': ['hold', 'hold', 'hold'] };
  await begin(app); await state(app, 'run');
  await saved(app, 3, 1, 'new'); await app.waitForTimeout(700);
  await app.click('#go'); await state(app, 'fail');
  site.trouble = {}; await app.reload(); await begin(app); await state(app, 'done'); site.version = 1;
  assert.match(await app.locator('.part:has(.new) li', { hasText: 'Updated' }).allTextContents().then(all => all.join()), /notas\.pdf/);
  const { files, reused } = await latest(app); assert.equal(files - reused, 0, 'downloaded files again that the stopped export had saved');
  await app.close();
});

test('existing items are not reported as new after a stopped export', async () => {
  const app = await openApp(); await clear(app);
  await begin(app); await state(app, 'done');
  await app.reload(); site.trouble = { '/mod/quiz/view.php?id=6': ['hold', 'hold', 'hold'] };
  await begin(app); await state(app, 'run');
  await saved(app, 3); await app.waitForTimeout(700);
  await app.click('#go'); await state(app, 'fail');
  site.trouble = {}; await app.reload(); await begin(app); await state(app, 'done');
  assert.equal(await app.locator('.part:has(.new)').count(), 0, 'reported existing items as new');
  await app.close();
});

test('stopping while documents are being read keeps the copy', async () => {
  const app = await openApp(); await clear(app);
  await app.evaluate(() => { const get = File.prototype.arrayBuffer; File.prototype.arrayBuffer = function () { return /\.pdf$/.test(this.name) ? new Promise(() => {}) : get.call(this); }; });
  await folder(app);
  await app.evaluate(() => { // record the progress of each stage at every change
    const steps = [...document.querySelectorAll('#steps li')]; window.bars = [];
    new MutationObserver(() => bars.push([...steps.map(li => parseFloat(li.style.getPropertyValue('--p'))), steps.findIndex(li => li.ariaCurrent)])).observe(document.getElementById('steps'), { subtree: true, attributes: true, attributeFilter: ['style'] });
  });
  await app.click('#go'); await second(app);
  const bars = await app.evaluate(() => bars);
  assert.ok(bars.some(([first, last, at]) => at === 0 && first > 0 && first <= 100 && last === 0), `the first stage does not progress on its own: ${JSON.stringify(bars)}`);
  assert.ok(bars.filter(b => b[2] === 1).every(([first]) => first === 100), `the second stage started before the first was complete: ${JSON.stringify(bars)}`);
  await app.waitForTimeout(700); await app.click('#go'); await state(app, 'fail');
  await app.reload(); // restores the original File.arrayBuffer
  const files = await save(app, path.join(tmp, 'reading'));
  assert.ok(files.includes('index.html') && files.includes('pages/page-1.html'), `got ${files}`);
  await app.close();
});

test('closing the export tabs during a pause leaves the existing copy unchanged', async () => {
  const app = await openApp(); await clear(app);
  await begin(app); await state(app, 'done');
  const before = await text(app, 'Curso de prueba/index.html'); await app.reload();
  site.trouble = { '/mod/quiz/view.php?id=6': [503, 503, 503], '/course/view.php?id=7': [undefined, undefined, 503, 503, 503, 503] };
  await begin(app); await state(app, 'offline');
  await app.evaluate(async () => { const me = await chrome.tabs.getCurrent(); const [g] = await chrome.tabGroups.query({}); const tabs = await chrome.tabs.query({ groupId: g.id }); await chrome.tabs.remove(tabs.filter(t => t.id !== me.id).map(t => t.id)); });
  await state(app, 'fail'); site.trouble = {};
  assert.match(await app.innerText('#now'), /tab/i); assert.equal(await text(app, 'Curso de prueba/index.html'), before);
  await app.close();
});

test('a double click starts a single export and does not stop it', async () => {
  const app = await openApp(); await clear(app); site.hits.length = 0;
  await folder(app); await app.dblclick('#go', { delay: 40 }); await state(app, 'done');
  assert.equal(site.hits.filter(h => h === '/mod/quiz/view.php?id=6').length, 1);
  assert.equal(await app.locator('#results .part').count(), 2);
  await app.close();
});

test('shows a reason for each course if all of them fail, and selects them for retrying', async () => {
  const list = [['7', 'Curso de prueba'], ['9', 'Curso cerrado'], ['20', 'Herramienta']];
  const app = await openApp({ query: { root: site.root, course: '7', name: 'Curso de prueba', pick: '9,20', list } }); await clear(app);
  await begin(app); await state(app, 'fail');
  assert.equal(await app.locator('#results > .row').count(), 2); assert.match(await outcome(app), /^2 courses are incomplete\n[^]*no longer[^]*outside the course/);
  await app.close();
  const one = await openApp({ query: { root: site.root, course: '7', name: 'Curso de prueba', pick: '9', list } });
  assert.deepEqual(await chose(one), ['Curso cerrado'], 'another course is selected');
  await one.close();
});

test('a course folder can be chosen as the destination, but only for that course', async () => {
  const app = await openApp(); await clear(app);
  await begin(app); await state(app, 'done'); await app.reload();
  await app.evaluate(async () => { const top = await navigator.storage.getDirectory(); window.showDirectoryPicker = () => top.getDirectoryHandle('Curso de prueba'); });
  await app.click('#change'); await app.waitForFunction(() => document.getElementById('place-name').textContent === 'Curso de prueba');
  await begin(app); await state(app, 'done');
  assert.equal(await opens(app), 'Curso de prueba');
  await assert.rejects(text(app, 'Curso de prueba/Curso de prueba/index.html'));
  await app.reload(); await ready(app); assert.notEqual(await app.innerText('#place-name'), 'Curso de prueba', 'the course folder was remembered as the destination for all courses');
  await app.close();
});

test('uses the most recently used tab if several show Moodle', async () => {
  const tabs = [];
  for (const id of [8, 7]) { const tab = await browser.newPage(); await tab.goto(`${site.root}/course/view.php?id=${id}`); await tab.bringToFront(); tabs.push(tab); }
  await tabs[1].evaluate(() => { const get = window.fetch; window.fetch = (...a) => new Promise(r => setTimeout(r, 300)).then(() => get(...a)); }); // make it the last to respond
  const app = await openApp({ query: { error: 'not-moodle' } }); await ready(app);
  assert.match(app.url(), /course=7/);
  await app.close(); for (const tab of tabs) await tab.close();
});

test('if antivirus software blocks the search index, only search is lost, and the next export restores it', async () => {
  const app = await openApp(); await clear(app); await refuse(app, '^search');
  await begin(app); await state(app, 'done');
  const [name, ...more] = await refused(app), report = await outcome(app);
  assert.deepEqual(more, [], 'retried a blocked file, which would only trigger another alert');
  assert.equal(await app.getAttribute('#results .limit', 'title'), `assets/${name}`); assert.ok(/Blocked by your antivirus/.test(report) && /Search is not available in this copy/.test(report), report);
  assert.match(report, /^4 items are missing\n/, 'counted one of the copy\'s own files as a course file'); assert.equal(await app.locator('#results .limit').count(), 1);
  const out = path.join(tmp, 'refused'), files = await save(app, out), dir = path.join(out, 'Curso de prueba');
  assert.ok(files.includes('index.html') && files.includes('pages/page-1.html') && files.includes('assets/offline.js'));
  const viewer = await chromium.launch();
  try {
    const page = await (await viewer.newContext({ offline: true })).newPage();
    await page.goto(pathToFileURL(path.join(dir, 'index.html')).href);
    await page.locator('#mo-lens').click(); await page.getByText('The search index was not saved').waitFor();
    await page.keyboard.type('guia'); assert.doesNotMatch(await page.innerText('#mo-search'), /No results/);
  } finally { await viewer.close(); }

  // A copy saved by an earlier version, whose search index was a script
  const old = 'search-00000000-0000-4000-8000-000000000000.js';
  await app.reload();
  await app.evaluate(async old => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Curso de prueba'), assets = await dir.getDirectoryHandle('assets');
    const put = async (at, name, text) => { const w = await (await at.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close(); };
    for (const name of [old, 'search.js']) await put(assets, name, 'window.moSearch = [];');
    const kept = JSON.parse(await (await (await dir.getFileHandle('export-data.json')).getFile()).text());
    await put(dir, 'export-data.json', JSON.stringify({ ...kept, search: 'assets/' + old }));
  }, old);
  await begin(app); await state(app, 'done');
  const again = path.join(tmp, 'accepted'), now = await save(app, again); await app.close();
  assert.deepEqual(fs.readdirSync(again), ['Curso de prueba']);
  const [index, ...others] = now.filter(f => /search/.test(f));
  assert.match(index, /^assets\/search-[\da-f-]{36}\.html$/); assert.deepEqual(others, [], 'the old search index was not removed');
  assert.equal(JSON.parse(fs.readFileSync(path.join(again, 'Curso de prueba/export-data.json'))).search, index);
  const text = fs.readFileSync(path.join(again, 'Curso de prueba', index), 'utf8');
  assert.ok(text.includes('<p>El gradiente</p>'), 'the search index is not plain HTML'); assert.deepEqual(text.match(/<script.*/g), ['<script src="offline.js"></script></body></html>']);
});

test('lists files blocked by antivirus software or the browser, and restores files that are deleted later', async () => {
  const app = await openApp(); await clear(app); await refuse(app, '^(notas\\.pdf|offline\\.js)$'); await refuse(app, '^theme\\.js$', true);
  await begin(app); await state(app, 'done');
  assert.deepEqual((await refused(app)).sort(), ['notas.pdf', 'offline.js', 'theme.js'], 'retried a blocked file');
  const report = await app.locator('#results .part', { has: app.locator('.bad') }).locator('li').evaluateAll(all => all.map(l => l.textContent));
  assert.ok(report.some(l => l.startsWith('notas.pdfBlocked by')), report); assert.equal(await app.locator('#results .part > button').innerText(), 'Try again');
  const limits = await app.locator('#results .limit').evaluateAll(all => all.map(l => `${l.textContent} ${l.title}`)); assert.equal(limits.length, 2);
  for (const [what, file] of [[/^Menus, collapsible sections/, 'assets/offline.js'], [/^Light and dark mode cannot be toggled/, 'assets/theme.js']]) assert.ok(limits.some(l => what.test(l) && l.includes('Blocked by') && l.endsWith(' ' + file)), `${file}: ${limits}`);
  const files = await save(app, path.join(tmp, 'blocked')), guide = files.find(f => f.endsWith('Guía.pdf'));
  assert.ok(guide && files.includes('pages/page-1.html') && !files.some(f => /notas\.pdf|offline\.js|theme\.js/.test(f)), 'part of a blocked file was left behind');
  await app.reload();
  await app.evaluate(async parts => { let d = await navigator.storage.getDirectory(); for (const p of ['Curso de prueba', ...parts.slice(0, -1)]) d = await d.getDirectoryHandle(p); await d.removeEntry(parts.at(-1)); }, guide.split('/'));
  await begin(app); await state(app, 'done');
  const now = await save(app, path.join(tmp, 'unblocked')); await app.close();
  for (const f of [guide, 'assets/offline.js', 'assets/theme.js']) assert.ok(now.includes(f), f);
  assert.ok(now.some(f => f.endsWith('notas.pdf')));
});

test('a blocked state file does not stop the export, and a single failed file is not mistaken for a missing folder', async () => {
  const app = await openApp(); await clear(app); await refuse(app, '^export-data');
  await app.evaluate(() => {
    const real = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = function (...a) { if (this.name === 'page-1.html') throw new DOMException('x', 'NotFoundError'); return real.apply(this, a); };
  });
  await begin(app); await state(app, 'done');
  assert.deepEqual(await refused(app), ['export-data.json']);
  const report = await outcome(app);
  assert.match(report, /will create a new copy.*Blocked by/); assert.match(report, /page\/view\.php\?id=1$/m);
  assert.ok((await save(app, path.join(tmp, 'stateless'))).includes('pages/quiz-6.html'));
  await app.close();
});

test('reports a blocked course list page, and does not leave an empty file', async () => {
  const app = await openApp({ query: { root: site.root, pick: '7,8', list: [['7', 'Curso de prueba'], ['8', 'Otro & curso']] } }); await clear(app); await refuse(app, '^Moodle', true);
  await begin(app); await state(app, 'done');
  assert.match(await app.locator('#results > *').first().innerText(), /course list page is missing\s+Blocked by/);
  assert.match(await app.innerText('#hint'), /index\.html in each course folder/);
  assert.deepEqual(await app.evaluate(async () => { const all = []; for await (const n of (await navigator.storage.getDirectory()).keys()) all.push(n); return all.sort(); }), ['Curso de prueba', 'Otro & curso']);
  await app.close();
});

// ---------- The copy opened from the extension ----------
// Writes files into the folder of the test. files: path -> text
const put = (app, files) => app.evaluate(async files => {
  for (const [path, text] of Object.entries(files)) {
    const names = path.split('/'), last = names.pop(); let dir = await navigator.storage.getDirectory();
    for (const n of names) dir = await dir.getDirectoryHandle(n, { create: true });
    const w = await (await dir.getFileHandle(last, { create: true })).createWritable(); await w.write(text); await w.close();
  }
}, files);
// Waits until a tab shows the page at this path of the copy, and returns its frame
async function shown(tab, at) {
  await tab.waitForFunction(at => decodeURIComponent(location.hash).startsWith('#' + at) || (!location.hash && at === 'index.html'), at);
  await tab.waitForFunction(() => { const f = document.querySelectorAll('iframe'); return f.length === 1 && !f[0].style.visibility && !f[0].seen && (f[0].seen = true); }); // seen: ignore the frame of the previous page
  const frame = await (await tab.$('iframe')).contentFrame(); await frame.waitForLoadState(); return frame;
}
const openTab = async (app, click) => (await Promise.all([browser.waitForEvent('page'), click()]))[0];

test('the copy can be opened from the results, and works as it does from its folder', async () => {
  const app = await openApp(); await clear(app);
  await app.click('#go'); await state(app, 'done');
  const tab = await openTab(app, () => app.getByRole('button', { name: 'Open' }).click());
  const wrong = []; tab.on('pageerror', e => wrong.push(e.message)); tab.on('console', m => { if (m.type() === 'error') wrong.push(m.text()); });
  let page = await shown(tab, 'index.html');
  assert.equal(await tab.title(), 'Curso de prueba');
  assert.match(await page.locator('h1').evaluate(e => getComputedStyle(e).filter), /feOffset/, 'an address that contains quotes was truncated');
  const content = page.locator('#c1');
  await page.locator('[data-for=sectiontoggler]').click(); assert.ok(!await content.isVisible(), 'section did not collapse');
  await page.locator('[data-for=sectiontoggler]').click();
  await content.getByText('Apuntes').click(); page = await shown(tab, 'pages/page-1.html');
  await page.waitForLoadState('load'); assert.deepEqual(await page.$$eval('img', a => a.map(i => i.naturalWidth)), [1, 1], 'an image is missing');
  const dark = () => page.evaluate(() => document.documentElement.classList.contains('mo-dark'));
  assert.equal(await dark(), false); await page.click('#mo-theme'); assert.equal(await dark(), true);
  await tab.reload(); page = await shown(tab, 'pages/page-1.html'); assert.equal(await dark(), true, 'the theme was not remembered');
  await page.click('#mo-theme');
  await tab.goBack(); page = await shown(tab, 'index.html');

  await page.click('#mo-lens'); await tab.keyboard.type('gradiente'); await page.waitForSelector('#mo-search a'); // inside the PDF, on its second page
  await tab.keyboard.press('Enter');
  await tab.waitForFunction(() => /^#files\/.*\.pdf#page=2$/.test(location.hash) && /^blob:.*#page=2$/.test(document.querySelector('iframe').src));
  assert.equal(await tab.title(), 'Guía.pdf');
  await tab.goBack(); page = await shown(tab, 'index.html');
  await tab.evaluate(() => { location.hash = 'pages/assign-14.html'; }); page = await shown(tab, 'pages/assign-14.html');
  assert.equal(await page.frameLocator('iframe.h5p-player').getByText('Ejercicio interactivo').count(), 1, 'the H5P activity is not visible');
  await tab.evaluate(() => { location.hash = 'pages/no-existe.html'; }); await tab.getByText('not included in the offline copy').waitFor();
  await tab.getByRole('button').click(); await shown(tab, 'index.html');
  assert.deepEqual(wrong, []);
  await tab.close(); await app.close();
});

// Creates a course from the given files and opens it. prepare: runs in the tab and its frames before any other script
async function openFolder(files, folder = 'Curso', prepare = () => {}) {
  const app = await openApp(); await clear(app);
  await put(app, { 'Curso/index.html': '<title>Curso</title><h1>Curso</h1>', 'Curso/export-data.json': '{"title":"Curso","course":"https://example.com/course/view.php?id=1"}', ...files });
  await app.evaluate(async () => { const dir = await navigator.storage.getDirectory(); await (await import('./open.js')).store('readwrite', s => s.put(dir, 'copy')); });
  const tab = await browser.newPage(); await tab.addInitScript(prepare); await tab.goto(`chrome-extension://${id}/copy.html?${new URLSearchParams({ folder })}`);
  return [tab, app];
}
// A page that tries every known way to run code or send requests. Each one contacts the server and leaves a mark if it succeeds
const hostile = () => {
  const out = `${site.other}/fuga-`, run = name => `document.documentElement.dataset.ran = '${name}'; new Image().src = '${out}${name}'; top.postMessage('${name}', '*'); top.document.title = 'ran'`;
  const doc = name => `<script>parent.document.documentElement.dataset.ran = '${name}'; ${run(name)}</script>`;
  return `<!DOCTYPE html><html onclick="${run('raiz')}"><head><title>Entrega</title><base href="${out}base/"><meta http-equiv="refresh" content="0;url=${out}refresh"><meta http-equiv="refresh" content="1;url=javascript:${run('refreshjs')}">
    <link rel="prefetch" href="${out}prefetch"><link rel="preconnect" href="${site.other}"><link rel="stylesheet" href="${out}css"><link rel="stylesheet" href="mal.css"><link rel="modulepreload" href="${out}modulo">
    <style>@import url("${out}import"); @import '${out}import2'; body { background: url(${out}fondo) } h1 { background: u\\72l(${out}escape) }</style>
    <script>${run('script')}</script><script src="mal.js"></script><script src="${out}js"></script><script type="module">import '${out}modulo2'</script><script type="speculationrules">{"prefetch":[{"source":"list","urls":["${out}especula"]}]}</script></head>
    <body onload="${run('onload')}" background="${out}background"><h1>Trabajo de clase</h1>
    <img src="x" onerror="${run('onerror')}"><img src="${out}img"><img srcset="${out}srcset 1x"><picture><source srcset="${out}picture"><img></picture><img src="dibujo.svg" alt="svg">
    <svg onload="${run('svgload')}"><script>${run('svgscript')}</script><use href="${out}use#a"/><image href="${out}image"/><animate onbegin="${run('animate')}" attributeName="x" dur="1s"/><foreignObject><iframe src="${out}foreign"></iframe></foreignObject></svg>
    <iframe src="javascript:${run('framejs')}"></iframe><iframe src="${out}frame"></iframe><iframe src="data:text/html,<script>top.postMessage('data','*')</script>"></iframe><iframe src="otra.html"></iframe><iframe src="../../index.html"></iframe>
    <iframe srcdoc="${esc(doc('srcdoc') + `<img src=x onerror="${run('srcdocerror')}"><iframe src="${out}srcdocframe"></iframe>`)}"></iframe>
    <object data="${out}object"></object><object data="otra.html"></object><embed src="${out}embed"><embed src="dibujo.svg"><video src="${out}video" poster="${out}poster" autoplay></video><audio src="${out}audio" autoplay></audio>
    <form action="${out}form" id="f"><input name="clave" value="1" autofocus onfocus="${run('onfocus')}"><button formaction="${out}formaction">Entrar</button></form><details open ontoggle="${run('ontoggle')}"></details>
    <noscript><p title="</noscript><img src=x onerror=${run('noscript').replaceAll(' ', '')}>"></p></noscript><template><script>${run('template')}</script></template><div><template shadowrootmode="open"><img src=x onerror="${run('shadow')}"></template></div>
    <a id="js" href="javascript:${run('enlace')}">javascript</a><a id="ping" href="#nada" ping="${out}ping">ping</a><a id="otro" href="../../../Otro/index.html">otro</a><a id="puntos" href="..%2f..%2f..%2fOtro%2findex.html">puntos</a><a id="barras" href="..%5c..%5c..%5cOtro%5cindex.html">barras</a>
    <img class="ajena" src="../../../Otro/foto.svg"><img class="ajena" src="..%2f..%2f..%2fOtro%2ffoto.svg"></body></html>`;
};
const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const dibujo = ran => `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" onload="top.postMessage('svg','*')"><script>top.postMessage('svg','*');new Image().src='${site.other}/fuga-${ran}'</script><image href="${site.other}/fuga-svgimage"/><rect width="20" height="20"/></svg>`;
const evil = () => ({
  'Curso/files/01 - Tema/entrega.html': hostile(), 'Curso/files/01 - Tema/otra.html': '<script>top.postMessage("otra","*")</script>', 'Curso/files/01 - Tema/mal.js': 'document.documentElement.dataset.ran = "archivo"',
  'Curso/files/01 - Tema/mal.css': `@import url("${site.other}/fuga-css2"); h1 { color: rgb(1, 2, 3); background: url(${site.other}/fuga-css3) }`, 'Curso/files/01 - Tema/dibujo.svg': dibujo('svg'),
  'Otro/index.html': '<title>Otro</title>NOTAS DE OTRO', 'Otro/export-data.json': '{"title":"Otro","course":"https://example.com/course/view.php?id=2"}', 'Otro/foto.svg': dibujo('ajena'),
});
const leaks = () => site.hits.filter(h => /fuga/.test(h));
// Checks that nothing ran in any frame, sent a message to the parent page or reached the server
async function nothing(tab, why) {
  await tab.waitForTimeout(1500);
  for (const f of tab.frames()) { // a frame that the browser blocked may never respond
    const ran = await Promise.race([f.evaluate(() => document.documentElement?.dataset.ran).catch(() => {}), new Promise(r => setTimeout(r, 1000))]);
    assert.equal(ran, undefined, `${why}: ran in ${f.url()}`);
  }
  assert.deepEqual(await tab.evaluate(() => window.heard), [], `${why}: something ran`); assert.deepEqual(leaks(), [], `${why}: a request reached the server`);
}
const hear = () => { if (window === top) { window.heard = []; addEventListener('message', e => heard.push(String(e.data))); } };

test('an uploaded page cannot run scripts, send requests or access another course when opened from the copy', async () => {
  site.hits.length = 0;
  const [tab, app] = await openFolder(evil(), 'Curso', hear), pages = browser.pages().length;
  await shown(tab, 'index.html');
  const open = async at => { await tab.evaluate(at => { location.hash = at; }, encodeURI(at)); return shown(tab, at); };
  let page = await open('files/01 - Tema/entrega.html');
  await nothing(tab, 'opened');
  assert.equal(await page.locator('h1').evaluate(e => getComputedStyle(e).color), 'rgb(1, 2, 3)', 'the page lost its styles');
  assert.equal(await page.locator('img[alt=svg]').evaluate(i => i.naturalWidth), 20, 'an image in the same folder is missing');
  assert.deepEqual(await page.$$eval('.ajena', a => a.map(i => i.naturalWidth)), [0, 0], 'shows an image from another course');
  for (const id of ['#js', '#ping', '#f button']) await page.click(id);
  await page.press('#f input', 'Enter'); await nothing(tab, 'clicked');
  for (const id of ['#otro', '#puntos', '#barras']) {
    await page.click(id); await tab.getByText('not included in the offline copy').waitFor(); await nothing(tab, id);
    page = await open('files/01 - Tema/entrega.html');
  }
  await open('files/01 - Tema/dibujo.svg'); await nothing(tab, 'svg');
  assert.equal(browser.pages().length, pages, 'a window was opened');
  assert.equal(await tab.evaluate(() => location.pathname), '/copy.html');
  await tab.close(); await app.close();
});

test('the sandbox contains an unsanitised page and a script running in it', async () => {
  site.hits.length = 0;
  const [tab, app] = await openFolder(evil(), 'Curso', hear); await shown(tab, 'index.html');
  await tab.evaluate(html => new Promise(ready => {
    const f = document.querySelector('iframe'); f.onload = () => {
      f.onload = null; const { port1, port2 } = new MessageChannel(); port1.onmessage = () => ready();
      f.contentWindow.postMessage({ html, files: [], key: 'x', kept: {} }, '*', [port2]);
    }; f.src = 'frame.html';
  }), hostile().replace(/<meta http-equiv="refresh"[^>]*>/g, ''));
  await nothing(tab, 'not cleaned');
  const got = await (await (await tab.$('iframe')).contentFrame()).evaluate(async out => {
    const got = {}, attempt = async (name, work) => { try { got[name] = await Promise.race([work(), new Promise((_, no) => setTimeout(no, 1000))]); } catch { /* blocked */ } };
    await attempt('chrome', () => chrome.runtime?.id || chrome.tabs || chrome.scripting || chrome.permissions);
    await attempt('storage', () => localStorage.length); await attempt('session', () => sessionStorage.length); await attempt('cookie', () => { document.cookie = 'a=1'; return document.cookie; });
    await attempt('database', () => new Promise((ok, no) => { const o = indexedDB.open('export'); o.onsuccess = () => ok('open'); o.onerror = no; }));
    await attempt('folder', () => navigator.storage.getDirectory().then(() => 'open')); await attempt('worker', () => navigator.serviceWorker.controller || 'there');
    await attempt('parent', () => parent.document.title); await attempt('file', () => fetch('file:///etc/hostname').then(() => 'read'));
    await attempt('fetch', () => fetch(out + 'fetch').then(r => r.status)); await attempt('blind', () => fetch(out + 'blind', { mode: 'no-cors' }).then(r => r.type));
    navigator.sendBeacon(out + 'beacon', 'x'); new WebSocket(out.replace('http', 'ws') + 'ws'); window.open(out + 'open'); try { top.location = out + 'top'; } catch { /* refused */ }
    document.body.insertAdjacentHTML('beforeend', `<img src="${out}img2"><iframe src="${out}frame2"></iframe><form id="g" action="${out}form2"></form>`); document.getElementById('g').submit();
    location.href = out + 'own'; return got;
  }, `${site.other}/fuga-`);
  assert.equal(JSON.stringify(got), '{}');
  await tab.waitForTimeout(1500); assert.deepEqual(leaks(), []);
  assert.equal(await tab.evaluate(() => location.pathname), '/copy.html');
  await tab.close(); await app.close();
});

test('ignores requests from scripts in the copy without a user click', async () => {
  site.hits.length = 0;
  const [tab, app] = await openFolder({ ...evil(), 'Curso/assets/search-1.html': '<article><h2><a href="../index.html">Notas</a></h2><small></small><p>MIS NOTAS</p></article>', 'Otro/assets/search-2.html': '<article><h2><a href="../index.html">Notas</a></h2><small></small><p>OTRAS NOTAS</p></article>' }, 'Curso', () => {
    window.heard = []; const post = MessagePort.prototype.postMessage; // simulate a script that gained access to the message port
    if (window !== top) MessagePort.prototype.postMessage = function (m, ...rest) { if (m.ready) { window.port = this; const got = this.onmessage; this.onmessage = e => { heard.push(JSON.stringify(e.data)); try { got(e); } catch { /* not a response to a request from the page itself */ } }; } return post.call(this, m, ...rest); };
  });
  await shown(tab, 'index.html'); const pages = browser.pages().length;
  await tab.evaluate(() => { localStorage.removeItem('mo-theme'); localStorage.removeItem('theme'); });
  const ask = async (at, ...asks) => {
    await tab.evaluate(at => { location.hash = at; }, at); const page = await shown(tab, decodeURIComponent(at));
    await page.evaluate(asks => { setTimeout(() => asks.forEach(a => port.postMessage(a)), 6000); }, asks); // wait until the last user activation has expired
    await new Promise(r => setTimeout(r, 7000)); return (await page.evaluate(() => heard)).sort();
  };
  const out = `${site.other}/fuga-`;
  assert.deepEqual(await ask('%66iles/01 - Tema/entrega.html', { go: out + 'go' }, { go: out + 'tab', tab: true }, { go: `javascript:fetch('${out}js')` }, { go: 'mal.js' }, { go: 'otra.html', tab: true }, { keep: ['theme', 'dark'] }, { keep: ['mo-theme', '<b>'] }, { keep: ['__proto__', 'x'] }, { texts: '../../assets/search-1.html', n: 0 }), [], 'an uploaded page could read the search index');
  assert.deepEqual(await ask('index.html#x', { texts: '../Otro/assets/search-2.html', n: 0 }, { texts: '%2e%2e/Otro/assets/search-2.html', n: 0 }, { texts: 'export-data.json', n: 0 }, { texts: 'assets/search-1.html', n: 0 }), ['[0,[["Notas","index.html","","MIS NOTAS"]]]', '[0,null]', '[0,null]', '[0,null]']);
  assert.deepEqual(await tab.evaluate(() => [localStorage.theme, localStorage['mo-theme']]), [undefined, undefined]);
  assert.deepEqual(leaks(), []); assert.equal(browser.pages().length, pages, 'a window was opened'); assert.equal(await tab.evaluate(() => location.pathname), '/copy.html');
  await tab.close(); await app.close();
});

test('the course list can be opened, searches all courses and links to each one', async () => {
  const course = (n, more = {}) => ({ [`Curso ${n}/index.html`]: `<title>Curso ${n}</title><h1>Curso ${n}</h1>`, [`Curso ${n}/export-data.json`]: JSON.stringify({ title: `Curso ${n}`, course: `https://example.com/course/view.php?id=${n}`, ...more }) });
  const app = await openApp(); await clear(app);
  await put(app, { ...course(1, { search: 'assets/search-1.html' }), 'Curso 1/assets/search-1.html': '<article><h2><a href="../pages/%C3%B1u.html">Página ñu</a></h2><small>Tema</small><p>raíces</p></article>', 'Curso 1/pages/ñu.html': '<title>ñu</title>Raíces cuadradas',
    ...course(2), 'Curso 2/assets/search.js': 'window.moSearch = [["Vieja","index.html","","raíces de antes"]];' }); // the format used before version 1.13.1
  const tab = await openTab(app, () => app.evaluate(async () => { const dir = await navigator.storage.getDirectory(); await (await import('./export/library.js')).writeLibrary(dir); await (await import('./open.js')).openCopy(dir); }));
  let page = await shown(tab, 'index.html');
  assert.deepEqual(await page.locator('li a').evaluateAll(a => a.map(x => x.firstChild.textContent)), ['Curso 1', 'Curso 2']);
  await page.click('#mo-lens'); await page.fill('#mo-search input', 'raices');
  await page.waitForFunction(() => document.querySelectorAll('#mo-search a').length === 2);
  await page.locator('#mo-search a', { hasText: 'Página ñu' }).click();
  await tab.waitForURL(/folder=Curso\+1#pages/); page = await shown(tab, 'pages/ñu.html'); assert.equal(await tab.title(), 'ñu');
  await tab.goBack(); page = await shown(tab, 'index.html');
  await page.locator('li a', { hasText: 'Curso 2' }).click(); await tab.waitForURL(/folder=Curso\+2#index/); page = await shown(tab, 'index.html');
  assert.equal(await page.innerText('h1'), 'Curso 2');
  await tab.close(); await app.close();
});

test('explains why a copy cannot be opened, and asks for folder access again when it has expired', async () => {
  const files = { 'Curso/files/tarea.docx': 'tarea', 'Curso/index.html': '<title>Curso</title><iframe srcdoc="<a href=index.html#dentro>Dentro</a>"></iframe><a href="files/tarea.docx">Tarea</a><a id="fuera" href="https://example.com/x">Fuera</a>' };
  const [tab, app] = await openFolder(files, 'Curso', () => {
    if (!window.chrome?.tabs) return; let may = sessionStorage.may || 'prompt';
    FileSystemHandle.prototype.queryPermission = async () => may; FileSystemHandle.prototype.requestPermission = async () => { may = sessionStorage.may = navigator.userActivation.isActive ? 'granted' : 'denied'; return may; };
  });
  await tab.getByText('will ask for access to this folder again').waitFor(); await tab.getByRole('button', { name: 'Open' }).click();
  const page = await shown(tab, 'index.html');
  assert.equal(await page.frameLocator('iframe').getByText('Dentro').getAttribute('href'), null, 'a link that does not work was left');
  const [got] = await Promise.all([tab.waitForEvent('download'), page.getByText('Tarea').click()]); // the browser cannot display this type, so it is downloaded
  assert.equal(got.suggestedFilename(), 'tarea.docx'); assert.equal(fs.readFileSync(await got.path(), 'utf8'), 'tarea');
  let from; await browser.route('https://example.com/x', r => { from = r.request().headers().referer; return r.fulfill({ contentType: 'text/html', body: 'fuera' }); });
  await page.click('#fuera'); await tab.waitForURL('https://example.com/x'); assert.equal(from, undefined, 'the request included a referrer');
  await tab.goBack(); const back = await shown(tab, 'index.html');
  const other = await openTab(app, () => back.click('#fuera', { modifiers: ['Control'] })); assert.equal(await other.evaluate(() => window.opener), null); await other.close();
  await clear(app); await tab.reload(); await tab.getByText('no longer in its original location').waitFor();
  assert.ok(!await tab.getByRole('button').isVisible());
  await app.evaluate(async () => (await import('./open.js')).openCopy(await (await navigator.storage.getDirectory()).getDirectoryHandle('Solo', { create: true }), 'Solo'));
  await put(app, { 'Solo/index.html': '<title>Solo</title>' }); // the course folder itself was chosen
  await tab.goto(`chrome-extension://${id}/copy.html?folder=Solo`); await shown(tab, 'index.html'); assert.equal(await tab.title(), 'Solo');
  await Promise.all(browser.pages().filter(p => /copy\.html/.test(p.url())).map(p => p.close())); await app.close();
});
