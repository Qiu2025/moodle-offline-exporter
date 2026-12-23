import { t } from '../i18n.js';

// Timeouts, in milliseconds
export const STALL_TIMEOUT = 60000;    // a connection that receives no data
export const EXTERNAL_TIMEOUT = 15000; // the same for images on other sites, which may no longer exist
export const LOAD_TIMEOUT = 45000;     // a page that has not started to load
export const PAGE_TIMEOUT = 90000;     // a page that does not respond
export const SAVE_INTERVAL = 5000;     // interval between saves of the export state

// Only the exporter's own scripts may run in the copy, whatever a course page contains
export const POLICY = "script-src file: 'self'";

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const isHtml = type => /^(text\/html|application\/xhtml)/i.test(type || '');
export const abs = (v, base) => { try { return new URL(v, base).href; } catch { return null; } };
export const withoutHash = u => u.split('#')[0];

// why: reason to report. Empty for plain links, which are not reported
export class SkipError extends Error { constructor(why) { super(why || t('outside')); this.reason = why; } }
export class StopError extends Error {}
export class DiskError extends Error {} // nothing else can be saved, so the export ends
// The browser or antivirus software rejected a file. Chromium rejects close() with an AbortError, either after deleting
// the file or before moving it into place. Retrying would only trigger another alert
export class BlockedError extends Error { fatal = true; }

export function withTimeout(ms, promise) {
  let timer;
  return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error(t('stalled')), { stalled: true })), ms); })]).finally(() => clearTimeout(timer));
}

// Runs at most n tasks at a time
export function limiter(n) {
  let active = 0; const wait = [];
  return async fn => {
    if (active >= n) await new Promise(r => wait.push(r)); else active++;
    try { return await fn(); } finally { const next = wait.shift(); if (next) next(); else active--; }
  };
}

// Servers that compress responses modify the ETag in different ways: W/"abc", "abc-gzip"
export const normaliseEtag = tag => (tag || '').replace(/^W\//, '').replace(/"/g, '').replace(/[-;](gzip|br|zstd|deflate)$/, '');

// Moodle includes a revision number in some file addresses, which changes whenever the teacher updates the file
export const REVISION = /\/mod_(resource|folder|page)\/content\/\d+\//;
export const sameFile = key => key.replace(REVISION, m => m.replace(/\d+\/$/, ''));
