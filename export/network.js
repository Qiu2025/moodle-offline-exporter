import { t } from '../i18n.js';
import { STALL_TIMEOUT, StopError, withTimeout } from './common.js';

// The message for an HTTP error status
export const httpErrorText = status => status === 404 || status === 410 ? t('notThere') : status === 401 || status === 403 ? t('noAccess') : t('serverError', status);

// Requests to Moodle with the user's session, and to other sites without it
export class Network {
  /** @param {Pick<ExportParts, 'rules' | 'stopper' | 'ui'>} options */
  constructor({ rules, stopper, ui }) { this.rules = rules; this.stopper = stopper; this.ui = ui; }

  // Whether an address is a login or enrolment page, as opposed to an image stored in the same folder
  loginUrl(u) { return u.startsWith(this.rules.root + '/') && /^\/(login|enrol|auth)(\/([^?#]*\/)?([^/?#]+\.php(\/[^?#]*)?)?)?([?#]|$)/.test(u.slice(this.rules.root.length)); }

  // => null if the course can be read, or the reason it cannot
  /** @returns {Promise<'login' | 'offline' | 'closed' | null>} */
  async checkAccess() {
    try {
      const r = await withTimeout(STALL_TIMEOUT, fetch(this.rules.courseUrl, { credentials: 'include', cache: 'no-store' }));
      r.body?.cancel();
      if (r.status >= 500 || r.status === 429) return 'offline';
      if (r.url.startsWith(this.rules.root + '/') && /^\/(course\/(view|section)\.php|mod\/)/.test(r.url.slice(this.rules.root.length))) return null;
      if (!r.url.startsWith(this.rules.root + '/') || r.url.startsWith(this.rules.root + '/login/')) return 'login';
      return await this.isLoggedIn() ? 'closed' : 'login'; // redirected elsewhere
    } catch {
      try { // a login page on another site cannot be read, but the redirect to it shows that Moodle is responding
        const r = await withTimeout(STALL_TIMEOUT, fetch(this.rules.courseUrl, { credentials: 'include', cache: 'no-store', redirect: 'manual' }));
        if (r.type !== 'opaqueredirect') return 'offline';
        return await this.isLoggedIn().catch(() => false) ? null : 'login'; // or the course redirects to a blocked activity, which is reported when the page is opened
      } catch { return 'offline'; }
    }
  }
  // Whether a page that requires a login can be opened
  async isLoggedIn() {
    const mine = `${this.rules.root}/user/preferences.php`;
    const r = await withTimeout(STALL_TIMEOUT, fetch(mine, { credentials: 'include', cache: 'no-store' }));
    r.body?.cancel();
    return r.ok && r.url.startsWith(mine);
  }
  // Pauses while the session is expired, the network is down or the server is overloaded
  async ensureSession() {
    this.checking ??= (async () => {
      const { stopper } = this;
      for (let why; (why = await this.checkAccess());) { stopper.check(); if (why === 'closed') throw Object.assign(new Error(t('courseClosed')), { fatal: true }); await stopper.untilStopped(this.ui.pause(why)); stopper.check(); }
      this.ui.resume();
    })().finally(() => { this.checking = null; });
    return this.checking;
  }
  /** @param {string} url @param {number} [patience] @param {Record<string, string>} [headers] */
  async get(url, patience = STALL_TIMEOUT, headers = {}) {
    const own = url.startsWith(this.rules.root + '/');
    for (let i = 0; ; i++) {
      this.stopper.check();
      let err;
      try {
        const ctl = new AbortController();
        const r = await withTimeout(patience, fetch(url, { headers, credentials: own ? 'include' : 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.any([ctl.signal, this.stopper.signal]) })).catch(e => { ctl.abort(); throw e; });
        r.giveUp = () => ctl.abort(new Error(t('stalled')));
        if (own && this.loginUrl(r.url)) { r.body?.cancel(); err = new Error(t('noAccess')); }
        else if (r.ok || r.status === 304) return r;
        else { r.body?.cancel(); err = new Error(httpErrorText(r.status)); if (r.status < 500 && r.status !== 429) throw Object.assign(err, { fatal: true, gone: true }); }
      } catch (e) { if (e.fatal || e instanceof StopError) throw e; err = e; }
      if (i >= (own ? 2 : 0)) throw err;
      await this.ensureSession();
      await new Promise(r => setTimeout(r, 500 * (i + 1)));
    }
  }
  // The body of a response, aborted if it stalls
  /** @param {Response} r @param {(chunk: Uint8Array) => void} each */
  watch(r, each = () => {}) {
    let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(r.giveUp, STALL_TIMEOUT); };
    alive();
    return r.body.pipeThrough(new TransformStream({
      transform: (c, out) => { alive(); this.stopper.check(); each(c); out.enqueue(c); },
      flush: () => clearTimeout(timer),
    }));
  }
  /** @param {Response} r @param {(chunk: Uint8Array) => void} [each] */
  bytes(r, each) { return r.body ? new Response(this.watch(r, each)).arrayBuffer() : r.arrayBuffer(); }
  async html(r) { return new DOMParser().parseFromString(new TextDecoder().decode(await this.bytes(r)), 'text/html'); }
}
