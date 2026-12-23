// Shows a saved copy in a tab. Much of it was written by other people, and this page can use the extension and the
// folder, so it never puts anything of the copy in its own document nor gives it an address: it reads the files and hands
// them to frame.html, which the manifest makes a sandbox, with an origin of its own, no extension and no network. What
// the frame asks for is checked as if a stranger had sent it.
import { store } from './open.js';
import { swapUrls } from './export/assets.js';
import { viewerText } from './export/library.js';
import { relPath, decode } from './export/rules.js';
import { LIBRARY, readState } from './export/state.js';
import { t, translatePage } from './i18n.js';

const TOP = 'http://copy'; // stands for the folder of the course, so that no address leads out of it
const folder = new URLSearchParams(location.search).get('folder');
const main = document.querySelector('main'), parse = text => new DOMParser().parseFromString(text, 'text/html');
const KINDS = Object.entries({ page: /\.x?html?$/i, pdf: /\.pdf$/i, img: /\.(png|jpe?g|gif|svg|webp|avif|bmp|ico)$/i, video: /\.(mp4|m4v|webm|ogv|mov|mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i });
const kindOf = u => KINDS.find(([, names]) => names.test(u.pathname))?.[0]; // anything else is downloaded
const KEPT = { 'mo-theme': /^(dark|light)$/, 'mo-index': /^(open|closed)$/ }; // what the pages remember
const STAYS = /^\s*(data:|#|$)/i; // an address that needs no file
let root, here, turn = 0;

const inside = (href, from = TOP) => { try { const u = new URL(href, from); return u.origin === TOP ? u : null; } catch { return null; } };
// The browser itself refuses a name such as .. or with a slash in it
async function file(u) {
  const names = u.pathname.slice(1).split('/').map(decodeURIComponent), last = names.pop();
  let dir = root;
  for (const name of names) dir = await dir.getDirectoryHandle(name);
  return (await dir.getFileHandle(last)).getFile();
}
// As a browser reads a page: with the letters it says, or else the usual ones
function letters(buf) {
  const label = new TextDecoder('latin1').decode(buf.slice(0, 2048)).match(/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i)?.[1];
  for (const as of [label, 'utf-8']) try { if (as) return new TextDecoder(as, { fatal: as !== label }).decode(buf); } catch { /* not those */ }
  return new TextDecoder('latin1').decode(buf);
}

// Leaves only markup and looks, with a mark in place of each file it needs. => { html, files, key }: the frame puts
// files[n] where the mark key + n + '_' is. A stylesheet goes as text, since it has marks of its own
async function pack(doc, own) {
  const key = crypto.randomUUID().replaceAll('-', ''), files = [], known = new Map(), jobs = [];
  const mark = (v, from) => {
    if (STAYS.test(v)) return v;
    const u = inside(v, from); if (!u) return 'data:,';
    if (!known.has(u.pathname)) {
      const n = files.push(null) - 1; known.set(u.pathname, n);
      jobs.push(file(u).then(async f => { files[n] = /\.css$/i.test(u.pathname) ? await css(await f.text(), u) : f; }).catch(() => { /* it is not in the copy */ }));
    }
    return key + known.get(u.pathname) + '_' + u.hash;
  };
  const css = (text, from) => swapUrls(text, v => (STAYS.test(v) ? null : mark(v, from))); // null: as it was, quotes included
  const strip = async doc => {
    const $ = s => [...doc.querySelectorAll(s)];
    const set = $('frameset')[0]; if (set) { const b = doc.createElement('body'); b.append(...$('frame')); set.replaceWith(b); }
    $('script,noscript,template,base,meta[http-equiv],link:not([rel~="stylesheet" i])').forEach(e => e.remove());
    for (const e of $('iframe:not([srcdoc]),frame,object,embed')) { // a link to what it shows, as it would not open there
      const src = e.getAttribute('src') || e.getAttribute('data'), a = doc.createElement('a');
      if (!src || /^\s*(data|javascript|about|blob):/i.test(src)) { e.remove(); continue; }
      a.setAttribute('href', src); a.className = 'mo-embed'; a.textContent = e.title || decode(src.split(/[?#]/)[0].split('/').filter(Boolean).pop() || src); e.replaceWith(a);
    }
    for (const e of $('*')) for (const { name, value } of [...e.attributes]) {
      if (/^on|^(srcset|ping|action|formaction|background)$/i.test(name)) e.removeAttribute(name);
      else if (/^(src|poster)$/.test(name) || (/(^|:)href$/.test(name) && !e.matches('a,area'))) e.setAttribute(name, mark(value, here));
      else if (name === 'style') e.setAttribute(name, await css(value, here));
      else if (name === 'srcdoc') { const d = parse(value); await strip(d); d.querySelectorAll('a,area').forEach(a => { a.removeAttribute('href'); a.removeAttribute('xlink:href'); }); /* its clicks cannot be passed on */ e.setAttribute(name, d.documentElement.outerHTML); }
    }
    for (const e of $('style')) e.textContent = await css(e.textContent, here);
  };
  await strip(doc);
  if (own) { // its scripts are those of the extension and not the ones in the folder, which something else may have changed
    const script = src => { const s = doc.createElement('script'); s.setAttribute('src', src); return s; }, viewer = script('offline.js');
    if (folder) { doc.head.prepend(script('theme-copy.js')); viewer.setAttribute('data-search', relPath(here.pathname.slice(1), (await readState(root))?.search || 'assets/search.js')); }
    doc.body.append(viewer);
  }
  while (jobs.length) await Promise.all(jobs.splice(0)); // a stylesheet brings in more
  return { html: (doc.compatMode === 'CSS1Compat' ? '<!DOCTYPE html>' : '') + doc.documentElement.outerHTML, files, key };
}

// The text of a course for the search, as offline.js makes it out of the same page: [title, path, section, text]
async function texts(href) {
  const u = inside(href, here); if (!/\/assets\/search[\w-]*\.(html|js)$/.test(u?.pathname)) return null;
  const text = await (await file(u)).text();
  if (/\.js$/.test(u.pathname)) return JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)); // of versions before 1.13.1
  return [...parse(text).querySelectorAll('article')].map(a => [a.querySelector('a').textContent, decode(a.querySelector('a').getAttribute('href').replace('../', '')), a.querySelector('small').textContent, [...a.querySelectorAll('p')].map(p => p.textContent).join('\f')]);
}
// [folder, title, its texts] of each course next to the list
async function courses() {
  const all = [];
  for await (const [name, h] of root) { const d = h.kind === 'directory' && await readState(h); if (d) all.push([name, d.title || name, d.search || 'assets/search.js']); }
  return all;
}

// A link of the copy was clicked. y: where the page was, to be there again on the way back
async function go(href, tab, y) {
  let u; try { u = new URL(href, here); } catch { return; }
  const clicked = navigator.userActivation.isActive; // by a person, and not by a program that got to run in there
  if (u.origin !== TOP) { if (clicked && /^(https?|mailto|tel):$/.test(u.protocol)) { history.replaceState({ y }, ''); if (tab) window.open(u, '_blank', 'noopener,noreferrer'); else location.assign(u); } return; }
  let path = u.pathname.slice(1) + u.hash, at = location.search;
  if (!folder) { const [name, ...rest] = path.split('/'); path = rest.join('/'); at = '?' + new URLSearchParams({ folder: decode(name) }); }
  if (folder && !kindOf(u)) {
    if (!clicked) return;
    const a = document.createElement('a'), f = await file(u).catch(() => null); if (!f) return location.assign('#' + path);
    a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } else if (tab) { if (clicked) window.open('copy.html' + at + '#' + path, '_blank', 'noopener'); }
  else { history.replaceState({ y }, ''); location.assign(at === location.search ? '#' + path : 'copy.html' + at + '#' + path); }
}

// again: whether a click helps
function say(title, text, again = false) {
  document.querySelectorAll('iframe').forEach(f => f.remove());
  document.title = title; main.querySelector('h1').textContent = title; main.querySelector('p').textContent = text;
  main.querySelector('button').hidden = !again; main.hidden = false;
}

// The page before stays until this one is ready, so that nothing flashes
async function load() {
  const mine = ++turn;
  here = folder ? inside(location.hash.slice(1) || 'index.html') : new URL(LIBRARY, TOP);
  const own = /^\/(index\.html|pages\/[^/]+|Moodle\.html)$/.test(here?.pathname); // written by the exporter, and not uploaded by someone
  const name = decode(here?.pathname.split('/').pop() || ''), kind = here && kindOf(here), frame = document.createElement('iframe');
  const show = title => {
    if (mine !== turn) return frame.remove();
    for (const f of document.querySelectorAll('iframe')) if (f !== frame) { URL.revokeObjectURL(f.src); f.remove(); }
    main.hidden = true; document.title = frame.title = title || name; frame.style.visibility = ''; frame.focus();
  };
  try {
    if (!kind) throw new DOMException('', 'NotFoundError');
    const f = await file(here);
    if (kind === 'pdf') { frame.src = URL.createObjectURL(new Blob([f], { type: 'application/pdf' })) + here.hash; frame.onload = () => show(); } // the browser's own viewer
    else {
      let doc;
      if (kind === 'page') doc = parse(letters(await f.arrayBuffer()));
      else { doc = parse(`<!DOCTYPE html><body style="display:grid;place-items:center;height:100vh;margin:0"><${kind} controls style="max-width:100%;max-height:100vh">`); doc.querySelector(kind).setAttribute('src', here.pathname); }
      const page = { ...await pack(doc, own && kind === 'page'), hash: here.hash, y: history.state?.y, kept: Object.fromEntries(Object.keys(KEPT).map(k => [k, localStorage[k]])), text: viewerText(t(folder ? 'copySearch' : 'copySearchAll')), courses: folder ? undefined : await courses() };
      frame.sandbox = 'allow-scripts'; frame.src = 'frame.html';
      frame.onload = () => {
        frame.onload = null; // writing the page ends in another one
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = async ({ data: m }) => {
          if (m.ready) show(doc.title);
          else if (mine !== turn) return;
          else if (typeof m.go === 'string') go(m.go, !!m.tab, +m.y || 0);
          else if (m.keep && Object.hasOwn(KEPT, m.keep[0]) && KEPT[m.keep[0]].test(m.keep[1])) localStorage[m.keep[0]] = m.keep[1];
          else if (m.texts && own) port1.postMessage([m.n, await texts(m.texts).catch(() => null)]);
        };
        frame.contentWindow.postMessage(page, '*', [port2]);
      };
    }
    if (mine === turn) { frame.style.visibility = 'hidden'; document.body.append(frame); }
  } catch (e) {
    if (mine !== turn) return;
    if (e.name === 'NotAllowedError') return start();
    say(name, t('copyMissing'), true);
  }
}

// The browser forgets that it may read the folder, and gives it back only after a click
async function start(clicked) {
  root = null;
  const dir = await store('readonly', s => s.get('copy')).catch(() => null), title = folder || t('libraryTitle');
  if (!dir) return say(title, t('copyGone'));
  const may = await dir[clicked ? 'requestPermission' : 'queryPermission']({ mode: 'read' });
  if (may !== 'granted') return say(title, t('copyAsk'), true);
  try {
    root = folder ? await dir.getDirectoryHandle(folder).catch(e => { if (dir.name === folder) return dir; throw e; }) : dir; // the course itself may be what was chosen
    await root.getFileHandle(folder ? 'index.html' : LIBRARY);
  } catch { return say(title, t('copyGone')); }
  onhashchange = load; load();
}
translatePage();
main.querySelector('button').onclick = () => { if (root) location.assign('#index.html'); else start(true); };
start();
