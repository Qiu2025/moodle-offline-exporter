import { t } from '../i18n.js';
import { StopError } from './common.js';

// Stops the export, including everything that is waiting for a response
export class Stopper {
  stopped = false;
  controller = new AbortController();

  get signal() { return this.controller.signal; }
  stop(why = t('stopped')) { this.why = why; this.abort(new StopError(why)); }
  abort(error) { this.stopped = true; this.controller.abort(error); }
  // Clears the stopped state, so that the export can finish with what was downloaded
  reset() { this.stopped = false; this.controller = new AbortController(); }
  check() { if (this.stopped) throw new StopError(this.why || t('stopped')); }
  // Settles with the promise, or rejects as soon as the export is stopped
  untilStopped(promise) {
    const { signal } = this; let end;
    return Promise.race([promise, new Promise((_, no) => { end = () => no(signal.reason); if (signal.aborted) end(); else signal.addEventListener('abort', end); })]).finally(() => signal.removeEventListener('abort', end));
  }
}
