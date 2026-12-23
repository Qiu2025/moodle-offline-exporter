// Shows a saved copy in a tab. The copy contains untrusted content, and this page has access to the extension APIs and the
// folder, so it never inserts that content into its own document or navigates to it. Instead, it reads the files and passes
// them to frame.html, which the manifest declares as a sandboxed page: it has its own origin and no access to the extension
// or the network. Messages from the frame are treated as untrusted.
import { store } from './open.js';
import { swapUrls } from './export/assets.js';
import { viewerText } from './export/library.js';
import { relPath, decode } from './export/rules.js';
import { LIBRARY, readState } from './export/state.js';
import { t, translatePage } from './i18n.js';

const COPY_ORIGIN = 'http://copy'; // placeholder origin for the course folder, so that no URL can resolve outside it
const folder = new URLSearchParams(location.search).get('folder');
const main = document.querySelector('main'), parse = text => new DOMParser().parseFromString(text, 'text/html');
const KINDS = Object.entries({ page: /\.x?html?$/i, pdf: /\.pdf$/i, img: /\.(png|jpe?g|gif|svg|webp|avif|bmp|ico)$/i, video: /\.(mp4|m4v|webm|ogv|mov|mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i });
const kindOf = u => KINDS.find(([, names]) => names.test(u.pathname))?.[0]; // other types are downloaded
const STORED_SETTINGS = { 'mo-theme': /^(dark|light)$/, 'mo-index': /^(open|closed)$/ }; // settings the pages may store, with their valid values
const NO_FILE = /^\s*(data:|#|$)/i; // URLs that do not refer to a file
let root, here, turn = 0;

const resolveInCopy = (href, from = COPY_ORIGIN) => { try { const u = new URL(href, from); return u.origin === COPY_ORIGIN ? u : null; } catch { return null; } };
// The File System Access API rejects names such as ".." or names that contain a slash
async function file(u) {
  const names = u.pathname.slice(1).split('/').map(decodeURIComponent), last = names.pop();
  let dir = root;
  for (const name of names) dir = await dir.getDirectoryHandle(name);
  return (await dir.getFileHandle(last)).getFile();
}
// Decodes a page as a browser would: with its declared charset, or else as UTF-8 or Latin-1
function decodePage(buf) {
  const label = new TextDecoder('latin1').decode(buf.slice(0, 2048)).match(/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i)?.[1];
  for (const as of [label, 'utf-8']) try { if (as) return new TextDecoder(as, { fatal: as !== label }).decode(buf); } catch { /* unknown charset or invalid bytes: try the next one */ }
  return new TextDecoder('latin1').decode(buf);
}

// Reduces a page to its markup and styles, and replaces each file it needs with a placeholder. => { html, files, key }:
// the frame replaces the placeholder key + n + '_' with files[n]. Stylesheets are passed as text, since they contain
// placeholders too
async function preparePage(doc, own) {
  const key = crypto.randomUUID().replaceAll('-', ''), files = [], known = new Map(), jobs = [];
  const mark = (v, from) => {
    if (NO_FILE.test(v)) return v;
    const u = resolveInCopy(v, from); if (!u) return 'data:,';
    if (!known.has(u.pathname)) {
      const n = files.push(null) - 1; known.set(u.pathname, n);
      jobs.push(file(u).then(async f => { files[n] = /\.css$/i.test(u.pathname) ? await css(await f.text(), u) : f; }).catch(() => { /* not in the copy */ }));
    }
    return key + known.get(u.pathname) + '_' + u.hash;
  };
  const css = (text, from) => swapUrls(text, v => (NO_FILE.test(v) ? null : mark(v, from))); // null leaves the reference unchanged, including its quotes
  const strip = async doc => {
    const $ = s => [...doc.querySelectorAll(s)];
    const set = $('frameset')[0]; if (set) { const b = doc.createElement('body'); b.append(...$('frame')); set.replaceWith(b); }
    $('script,noscript,template,base,meta[http-equiv],link:not([rel~="stylesheet" i])').forEach(e => e.remove());
    for (const e of $('iframe:not([srcdoc]),frame,object,embed')) { // embedded pages cannot load in the sandbox, so link to them instead
      const src = e.getAttribute('src') || e.getAttribute('data'), a = doc.createElement('a');
      if (!src || /^\s*(data|javascript|about|blob):/i.test(src)) { e.remove(); continue; }
      a.setAttribute('href', src); a.className = 'mo-embed'; a.textContent = e.title || decode(src.split(/[?#]/)[0].split('/').filter(Boolean).pop() || src); e.replaceWith(a);
    }
    for (const e of $('*')) for (const { name, value } of [...e.attributes]) {
      if (/^on|^(srcset|ping|action|formaction|background)$/i.test(name)) e.removeAttribute(name);
      else if (/^(src|poster)$/.test(name) || (/(^|:)href$/.test(name) && !e.matches('a,area'))) e.setAttribute(name, mark(value, here));
      else if (name === 'style') e.setAttribute(name, await css(value, here));
      else if (name === 'srcdoc') { const d = parse(value); await strip(d); d.querySelectorAll('a,area').forEach(a => { a.removeAttribute('href'); a.removeAttribute('xlink:href'); }); /* clicks inside it cannot be forwarded */ e.setAttribute(name, d.documentElement.outerHTML); }
    }
    for (const e of $('style')) e.textContent = await css(e.textContent, here);
  };
  await strip(doc);
  if (own) { // use the extension's own scripts, since the ones in the folder may have been modified
    const script = src => { const s = doc.createElement('script'); s.setAttribute('src', src); return s; }, viewer = script('offline.js');
    if (folder) { doc.head.prepend(script('theme-copy.js')); viewer.setAttribute('data-search', relPath(here.pathname.slice(1), (await readState(root))?.search || 'assets/search.js')); }
    doc.body.append(viewer);
  }
  while (jobs.length) await Promise.all(jobs.splice(0)); // stylesheets can add more jobs
  return { html: (doc.compatMode === 'CSS1Compat' ? '<!DOCTYPE html>' : '') + doc.documentElement.outerHTML, files, key };
}

// Reads the search index of a course in the same format as offline.js: [title, path, section, text]
async function loadIndex(href) {
  const u = resolveInCopy(href, here); if (!/\/assets\/search[\w-]*\.(html|js)$/.test(u?.pathname)) return null;
  const text = await (await file(u)).text();
  if (/\.js$/.test(u.pathname)) return JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)); // format used before version 1.13.1
  return [...parse(text).querySelectorAll('article')].map(a => [a.querySelector('a').textContent, decode(a.querySelector('a').getAttribute('href').replace('../', '')), a.querySelector('small').textContent, [...a.querySelectorAll('p')].map(p => p.textContent).join('\f')]);
}
// => [folder, title, path of its search index] for each course in the folder
async function courses() {
  const all = [];
  for await (const [name, h] of root) { const d = h.kind === 'directory' && await readState(h); if (d) all.push([name, d.title || name, d.search || 'assets/search.js']); }
  return all;
}

// Follows a link clicked in the copy. y: scroll position of the current page, restored when the user goes back
async function followLink(href, tab, y) {
  let u; try { u = new URL(href, here); } catch { return; }
  const clicked = navigator.userActivation.isActive; // a real click, not a script running in the frame
  if (u.origin !== COPY_ORIGIN) { if (clicked && /^(https?|mailto|tel):$/.test(u.protocol)) { history.replaceState({ y }, ''); if (tab) window.open(u, '_blank', 'noopener,noreferrer'); else location.assign(u); } return; }
  let path = u.pathname.slice(1) + u.hash, at = location.search;
  if (!folder) { const [name, ...rest] = path.split('/'); path = rest.join('/'); at = '?' + new URLSearchParams({ folder: decode(name) }); }
  if (folder && !kindOf(u)) {
    if (!clicked) return;
    const a = document.createElement('a'), f = await file(u).catch(() => null); if (!f) return location.assign('#' + path);
    a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } else if (tab) { if (clicked) window.open('copy.html' + at + '#' + path, '_blank', 'noopener'); }
  else { history.replaceState({ y }, ''); location.assign(at === location.search ? '#' + path : 'copy.html' + at + '#' + path); }
}

// Shows a message instead of the page. again: also show a button to retry
function showMessage(title, text, again = false) {
  document.querySelectorAll('iframe').forEach(f => f.remove());
  document.title = title; main.querySelector('h1').textContent = title; main.querySelector('p').textContent = text;
  main.querySelector('button').hidden = !again; main.hidden = false;
}

// Loads the page in the URL hash. The previous page stays visible until the new one is ready, to avoid flicker
async function load() {
  const mine = ++turn;
  here = folder ? resolveInCopy(location.hash.slice(1) || 'index.html') : new URL(LIBRARY, COPY_ORIGIN);
  const own = /^\/(index\.html|pages\/[^/]+|Moodle\.html)$/.test(here?.pathname); // generated by the exporter, not uploaded to the course
  const name = decode(here?.pathname.split('/').pop() || ''), kind = here && kindOf(here), frame = document.createElement('iframe');
  const show = title => {
    if (mine !== turn) return frame.remove();
    for (const f of document.querySelectorAll('iframe')) if (f !== frame) { URL.revokeObjectURL(f.src); f.remove(); }
    main.hidden = true; document.title = frame.title = title || name; frame.style.visibility = ''; frame.focus();
  };
  try {
    if (!kind) throw new DOMException('', 'NotFoundError');
    const f = await file(here);
    if (kind === 'pdf') { frame.src = URL.createObjectURL(new Blob([f], { type: 'application/pdf' })) + here.hash; frame.onload = () => show(); } // use the browser's PDF viewer
    else {
      let doc;
      if (kind === 'page') doc = parse(decodePage(await f.arrayBuffer()));
      else { doc = parse(`<!DOCTYPE html><body style="display:grid;place-items:center;height:100vh;margin:0"><${kind} controls style="max-width:100%;max-height:100vh">`); doc.querySelector(kind).setAttribute('src', here.pathname); }
      const page = { ...await preparePage(doc, own && kind === 'page'), hash: here.hash, y: history.state?.y, kept: Object.fromEntries(Object.keys(STORED_SETTINGS).map(k => [k, localStorage[k]])), text: viewerText(t(folder ? 'copySearch' : 'copySearchAll')), courses: folder ? undefined : await courses() };
      frame.sandbox = 'allow-scripts'; frame.src = 'frame.html';
      frame.onload = () => {
        frame.onload = null; // document.write() fires another load event
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = async ({ data: m }) => {
          if (m.ready) show(doc.title);
          else if (mine !== turn) return;
          else if (typeof m.go === 'string') followLink(m.go, !!m.tab, +m.y || 0);
          else if (m.keep && Object.hasOwn(STORED_SETTINGS, m.keep[0]) && STORED_SETTINGS[m.keep[0]].test(m.keep[1])) localStorage[m.keep[0]] = m.keep[1];
          else if (m.texts && own) port1.postMessage([m.n, await loadIndex(m.texts).catch(() => null)]);
        };
        frame.contentWindow.postMessage(page, '*', [port2]);
      };
    }
    if (mine === turn) { frame.style.visibility = 'hidden'; document.body.append(frame); }
  } catch (e) {
    if (mine !== turn) return;
    if (e.name === 'NotAllowedError') return start();
    showMessage(name, t('copyMissing'), true);
  }
}

// Browsers do not keep folder permissions between sessions, and only prompt for them again after a click
async function start(clicked) {
  root = null;
  const dir = await store('readonly', s => s.get('copy')).catch(() => null), title = folder || t('libraryTitle');
  if (!dir) return showMessage(title, t('copyGone'));
  const may = await dir[clicked ? 'requestPermission' : 'queryPermission']({ mode: 'read' });
  if (may !== 'granted') return showMessage(title, t('copyAsk'), true);
  try {
    root = folder ? await dir.getDirectoryHandle(folder).catch(e => { if (dir.name === folder) return dir; throw e; }) : dir; // the user may have chosen the course folder itself
    await root.getFileHandle(folder ? 'index.html' : LIBRARY);
  } catch { return showMessage(title, t('copyGone')); }
  onhashchange = load; load();
}
translatePage();
main.querySelector('button').onclick = () => { if (root) location.assign('#index.html'); else start(true); };
start();
