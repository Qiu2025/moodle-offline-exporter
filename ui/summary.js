import { t } from '../i18n.js';
import { line } from './dom.js';
import { filesOf, missingOf } from './format.js';

// The row of a course. one: it is the only one, so the headline already says what is wrong
/** @param {Result} r @param {Result | false} [one] */
export function summary(r, one) {
  if (!r.ex) return line('i-alert', r.label, one ? '' : r.error, 'wrong');
  const wrong = r.partial ? t('notFinished') : r.failed ? missingOf(r.failed) : '';
  return line(wrong ? 'i-alert' : 'i-done', r.folder, wrong ? !one && wrong : filesOf(r.ex.count.files), wrong ? 'wrong' : 'good');
}
