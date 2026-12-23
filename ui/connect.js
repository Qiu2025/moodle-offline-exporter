import { detect, isLoggedIn, findMoodleSites } from '../detect.js';
import { t } from '../i18n.js';
import { returnToPage } from './attention.js';
import { $, makeIcon, make } from './dom.js';
import { keepCourses, page, q } from './page.js';
import { state, title } from './state.js';

/** @type {() => Promise<void>} */
export let openMoodle; // connects to the Moodle site at the address the user entered

// Used when the extension is opened outside Moodle. Continues automatically as soon as an accessible tab shows a Moodle site.
// Otherwise asks for its address and opens it in a background tab, which is shown only if the user needs to log in
export async function findMoodle() {
  let gone = false, called = false; // called: this page sent the user to another tab, so it must bring them back
  /** @type {{ id: number, host: string, url: string, root: string, sent?: string, shown?: boolean, timer?: ReturnType<typeof setTimeout> } | null} */
  let mine = null; // the tab opened by this page. root: its Moodle site, once known. sent: the site whose login page was opened. shown: the user has seen it
  const tried = new Map(); // tab id -> its address, and when it may be inspected again
  const inspect = async tab => {
    const last = tried.get(tab.id);
    if (last && last.url === tab.url && last.until > Date.now()) return false;
    tried.set(tab.id, { url: tab.url, until: Date.now() + 8000 }); // a frozen or navigating tab may never respond
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', injectImmediately: true, func: detect }).catch(() => []);
    return r?.result?.root ? r.result : false;
  };
  const go = async found => {
    if (gone) return true;
    gone = true;
    if (called) await returnToPage(mine?.shown && mine.id, found.root);
    leave();
    const { list: courses, ...rest } = found; keepCourses(rest.root, JSON.parse(courses));
    location.replace('app.html?' + new URLSearchParams(rest)); return true;
  };
  // Inspects all tabs in parallel, so that an unresponsive one does not delay the others. => true once a Moodle site is found.
  // Prefers the most recently used tab, if it responds shortly after the first
  const look = async () => {
    const known = (await chrome.permissions.getAll()).origins.filter(o => !/^(\*|https?):\/\/\*\//.test(o));
    const tabs = known.length ? await chrome.tabs.query({ url: known, discarded: false }) : [];
    const asked = tabs.sort((a, b) => b.lastAccessed - a.lastAccessed).map(inspect);
    const first = await Promise.any(asked.map(p => p.then(r => r || Promise.reject()))).catch(() => null);
    if (!first || gone) return gone;
    const late = new Promise(r => setTimeout(r, 500));
    for (const p of asked) { const r = await Promise.race([p, late]); if (r) return go(r); }
    return go(first);
  };

  // Steps: start (enter the address), seek (searching), several (choose a site), signin (log in), course (open a course)
  const step = s => {
    state('none'); document.body.dataset.step = s;
    title({ several: t('whichMoodle'), signin: t('logInFirst'), course: t('openACourse') }[s] || t('appName'));
    const typing = s === 'start' || s === 'seek', away = s === 'signin' || s === 'course';
    $('glyph').setAttribute('href', s === 'seek' ? '#i-wait' : '#i-link');
    $('go-text').textContent = s === 'seek' ? t('looking') : away ? t('goToMoodle') : t('showCourses'); $('go').removeAttribute('aria-label');
    $('go').hidden = s === 'several'; $('go').ariaDisabled = String(s === 'seek');
    $('connect').hidden = !typing; $('site').hidden = typing; $('sites').hidden = s !== 'several';
    $('site-name').textContent = mine?.host || '';
    $('hint').textContent = s === 'signin' && !mine.root ? t('orIcon') : '';
    if (s === 'signin' && !mine.root) { const i = new Image(); i.src = 'icons/48.png'; i.alt = ''; $('hint').prepend(i); }
    if (s !== 'start') wrong('');
    $('status').textContent = s === 'start' ? '' : s === 'seek' ? t('looking') : page.name;
  };
  const wrong = text => { $('wrong').textContent = text; $('wrong').hidden = !text; $('address').ariaInvalid = String(!!text); };
  // Stops tracking the tab opened by this page, and closes it if the user never saw it
  const leave = () => { if (!mine) return; clearTimeout(mine.timer); if (!mine.shown) chrome.tabs.remove(mine.id).catch(() => {}); mine = null; };
  const startAgain = (text = '') => { leave(); step('start'); wrong(text); $('address').focus(); $('address').select(); };
  const show = () => { mine.shown = called = true; chrome.tabs.update(mine.id, { active: true }); };
  // The user needs to do something in the tab. Switches to it only once, and only if they are still on this page
  const need = s => { if (document.body.dataset.step !== s) { step(s); $('go').focus(); } if (!mine.shown && !document.hidden) show(); };
  const send = path => { const at = mine; chrome.tabs.update(at.id, { url: path }).catch(() => {}); settle(8000); };

  // Once the tab has settled, check whether it shows a Moodle site, a login page or a page that links to Moodle sites
  const settle = ms => { clearTimeout(mine.timer); mine.timer = setTimeout(judge, ms); };
  const judge = async () => {
    const at = mine, here = () => !gone && mine === at;
    const seen = chrome.scripting.executeScript({ target: { tabId: at.id }, world: 'MAIN', injectImmediately: true, func: detect, args: [true] })
      .then(([r]) => r.result, e => ({ error: /error/i.test(e.message) ? 'no-answer' : 'elsewhere' })); // elsewhere: a site the extension cannot access, such as an external login page
    const r = await Promise.race([seen, new Promise(r => setTimeout(r, 12000, { error: 'no-answer' }))]);
    if (!here() || !r) return; // the tab has navigated to another page, which will be checked separately
    if (r.root) return go(r);
    if (r.at && r.error !== 'not-moodle') at.root = r.at;
    if (r.error === 'not-course') return need('course');
    if (r.error === 'not-logged-in' && at.sent !== at.root) {
      at.sent = at.root;
      if (!/\/login\//.test((await chrome.tabs.get(at.id)).url)) return here() && send(at.root + '/login/index.php'); // the home page may be public, so open the login page
      if (!here()) return;
    }
    if (at.root || r.error === 'elsewhere') return need('signin');
    if (at.shown) return; // the user is still logging in
    if (r.error === 'no-answer') return startAgain(t('noAnswer'));
    const sites = await findMoodleSites([...r.links, [new URL('/moodle/', at.url).href, '']]);
    if (!here()) return;
    if (!sites.length) return startAgain(t('notMoodle'));
    const open = sites.length > 1 ? await Promise.all(sites.map(([root]) => isLoggedIn(root))) : [true];
    if (!here()) return;
    const enter = root => { at.root = root; step('seek'); $('go').focus(); send(root + '/my/'); };
    if (open.filter(Boolean).length === 1) return enter(sites[open.indexOf(true)][0]);
    step('several');
    $('sites').replaceChildren(...sites.map(([root, name]) => {
      const b = make('button', '', make('span', '', make('b', '', name), make('small', '', new URL(root).pathname)), makeIcon('i-more')); b.type = 'button'; b.onclick = () => enter(root);
      return make('li', '', b);
    }));
    $('sites').querySelector('button').focus();
  };
  chrome.tabs.onUpdated.addListener((id, change) => {
    if (!change.status && !change.url) return;
    tried.delete(id); look();
    if (id === mine?.id) settle(change.status === 'complete' ? 800 : 8000); // allow for redirects, and for pages that never finish loading
  });
  chrome.tabs.onRemoved.addListener(id => { if (id === mine?.id && !gone) { mine.shown = true; startAgain(); } });
  addEventListener('pagehide', leave);
  const soon = () => Promise.race([look(), new Promise(r => setTimeout(r, 2500))]);
  addEventListener('focus', look); setInterval(look, 1500); // poll as well, since a login can involve several pages and some never finish loading
  // The user opened the extension from a Moodle page instead, so this page is no longer needed
  new BroadcastChannel('moodle').onmessage = async () => { if (mine?.shown && !gone) { gone = true; chrome.tabs.remove((await chrome.tabs.getCurrent()).id); } };

  // The extension cannot see a tab's address without access to its site, so request access to this address only
  $('address').value = (q.get('at') || localStorage.root || '').replace(/^https:\/\//, '');
  $('address').oninput = () => { if (document.body.dataset.step === 'seek') { leave(); step('start'); } wrong(''); }; // the user is entering a different address
  $('site-change').onclick = () => startAgain();
  openMoodle = async () => {
    const now = document.body.dataset.step;
    if (now === 'seek') return;
    if (now !== 'start') return show();
    const typed = $('address').value.trim(); let u;
    try { u = new URL(/^https?:\/\//i.test(typed) ? typed : 'https://' + typed); } catch { /* shown below */ }
    if (!u || !/\.|^localhost$/.test(u.hostname)) return startAgain(t('badAddress'));
    if (!await chrome.permissions.request({ origins: [`${u.protocol}//${u.hostname}/*`] })) return startAgain(t('needAccess'));
    called = false; tried.clear(); step('seek'); if (await soon()) return;
    const me = await chrome.tabs.getCurrent(), root = localStorage.root, again = u.href.replace(/\/$/, '') === root;
    if (document.body.dataset.step !== 'seek') return;
    const tab = await chrome.tabs.create({ url: again ? root + '/my/' : u.href, active: false, index: me.index + 1, openerTabId: me.id });
    mine = { id: tab.id, host: u.host, url: u.href, root: again ? root : '' }; settle(8000);
  };
  $('connect').onsubmit = e => { e.preventDefault(); openMoodle(); };
  // Show this step only if no open tab has a Moodle site, to avoid a flash
  if (await soon()) return;
  step('start'); $('address').focus();
}
