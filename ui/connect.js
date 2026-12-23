import { detect, loggedIn, moodlesIn } from '../detect.js';
import { t } from '../i18n.js';
import { comeBack } from './attention.js';
import { $, glyph, make } from './dom.js';
import { keep, page, q } from './page.js';
import { state, title } from './state.js';

/** @type {() => Promise<void>} */
export let openMoodle; // goes to the Moodle whose address the user typed

// Opened outside Moodle: continue automatically as soon as a tab shows one that the extension can access. Otherwise ask for
// its address and look for it in a separate tab, which the user sees only if they have to log in
export async function findMoodle() {
  let gone = false, called = false; // called: the user was sent to a tab from here, so bring them back
  /** @type {{ id: number, host: string, url: string, root: string, sent?: string, shown?: boolean, timer?: ReturnType<typeof setTimeout> } | null} */
  let mine = null; // the tab opened from here: { id, host, root: its Moodle once known, sent: to log in, shown, timer }
  const tried = new Map(); // tab -> its address and when to look at it again
  const inspect = async tab => {
    const last = tried.get(tab.id);
    if (last && last.url === tab.url && last.until > Date.now()) return false;
    tried.set(tab.id, { url: tab.url, until: Date.now() + 8000 }); // a tab that is frozen or in between pages may never answer
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', injectImmediately: true, func: detect }).catch(() => []);
    return r?.result?.root ? r.result : false;
  };
  const go = async found => {
    if (gone) return true;
    gone = true;
    if (called) await comeBack(mine?.shown && mine.id, found.root);
    leave();
    const { list: courses, ...rest } = found; keep(rest.root, JSON.parse(courses));
    location.replace('app.html?' + new URLSearchParams(rest)); return true;
  };
  // Every tab on its own, so that one that does not answer does not hold up the rest. True once one shows Moodle:
  // the one used last, if it answers soon after the first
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

  // What the screen shows: start (the address), seek, several (Moodles to choose from), signin, or course (none is known yet)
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
  // Forget the tab opened from here, and close it if the user never saw it
  const leave = () => { if (!mine) return; clearTimeout(mine.timer); if (!mine.shown) chrome.tabs.remove(mine.id).catch(() => {}); mine = null; };
  const startAgain = (text = '') => { leave(); step('start'); wrong(text); $('address').focus(); $('address').select(); };
  const show = () => { mine.shown = called = true; chrome.tabs.update(mine.id, { active: true }); };
  // The user is needed in the tab. It is brought to them once, and not if they are doing something else by now
  const need = s => { if (document.body.dataset.step !== s) { step(s); $('go').focus(); } if (!mine.shown && !document.hidden) show(); };
  const send = path => { const at = mine; chrome.tabs.update(at.id, { url: path }).catch(() => {}); settle(8000); };

  // Once the tab has come to rest: is it a Moodle, does it want a login, or does it only link to some?
  const settle = ms => { clearTimeout(mine.timer); mine.timer = setTimeout(judge, ms); };
  const judge = async () => {
    const at = mine, here = () => !gone && mine === at;
    const seen = chrome.scripting.executeScript({ target: { tabId: at.id }, world: 'MAIN', injectImmediately: true, func: detect, args: [true] })
      .then(([r]) => r.result, e => ({ error: /error/i.test(e.message) ? 'no-answer' : 'elsewhere' })); // elsewhere: on a site without access, such as one to log in
    const r = await Promise.race([seen, new Promise(r => setTimeout(r, 12000, { error: 'no-answer' }))]);
    if (!here() || !r) return; // on to another page, which is looked at in its turn
    if (r.root) return go(r);
    if (r.at && r.error !== 'not-moodle') at.root = r.at;
    if (r.error === 'not-course') return need('course');
    if (r.error === 'not-logged-in' && at.sent !== at.root) {
      at.sent = at.root;
      if (!/\/login\//.test((await chrome.tabs.get(at.id)).url)) return here() && send(at.root + '/login/index.php'); // its front page is for everyone
      if (!here()) return;
    }
    if (at.root || r.error === 'elsewhere') return need('signin');
    if (at.shown) return; // the user is on their way
    if (r.error === 'no-answer') return startAgain(t('noAnswer'));
    const sites = await moodlesIn([...r.links, [new URL('/moodle/', at.url).href, '']]);
    if (!here()) return;
    if (!sites.length) return startAgain(t('notMoodle'));
    const open = sites.length > 1 ? await Promise.all(sites.map(([root]) => loggedIn(root))) : [true];
    if (!here()) return;
    const enter = root => { at.root = root; step('seek'); $('go').focus(); send(root + '/my/'); };
    if (open.filter(Boolean).length === 1) return enter(sites[open.indexOf(true)][0]);
    step('several');
    $('sites').replaceChildren(...sites.map(([root, name]) => {
      const b = make('button', '', make('span', '', make('b', '', name), make('small', '', new URL(root).pathname)), glyph('i-more')); b.type = 'button'; b.onclick = () => enter(root);
      return make('li', '', b);
    }));
    $('sites').querySelector('button').focus();
  };
  chrome.tabs.onUpdated.addListener((id, change) => {
    if (!change.status && !change.url) return;
    tried.delete(id); look();
    if (id === mine?.id) settle(change.status === 'complete' ? 800 : 8000); // a page may send on to another, and some never finish loading
  });
  chrome.tabs.onRemoved.addListener(id => { if (id === mine?.id && !gone) { mine.shown = true; startAgain(); } });
  addEventListener('pagehide', leave);
  const soon = () => Promise.race([look(), new Promise(r => setTimeout(r, 2500))]);
  addEventListener('focus', look); setInterval(look, 1500); // a login goes through several pages, and some never finish loading
  // Opened from the icon on a Moodle after all: this page has nothing left to wait for
  new BroadcastChannel('moodle').onmessage = async () => { if (mine?.shown && !gone) { gone = true; chrome.tabs.remove((await chrome.tabs.getCurrent()).id); } };

  // Without access the browser does not tell which pages are open, so ask for it for this one address
  $('address').value = (q.get('at') || localStorage.root || '').replace(/^https:\/\//, '');
  $('address').oninput = () => { if (document.body.dataset.step === 'seek') { leave(); step('start'); } wrong(''); }; // another address after all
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
  // Shown only if there is no Moodle to go on with, so that it does not flash by
  if (await soon()) return;
  step('start'); $('address').focus();
}
