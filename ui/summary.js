import { t } from '../i18n.js';
import { rowContent } from './dom.js';
import { fileCount, missingCount } from './format.js';

// The result row of a course. one: set if it is the only course, in which case the headline already shows the problem
/** @param {Result} r @param {Result | false} [one] */
export function summary(r, one) {
  if (!r.ex) return rowContent('i-alert', r.label, one ? '' : r.error, 'wrong');
  const wrong = r.partial ? t('notFinished') : r.failed ? missingCount(r.failed) : '';
  return rowContent(wrong ? 'i-alert' : 'i-done', r.folder, wrong ? !one && wrong : fileCount(r.ex.count.files), wrong ? 'wrong' : 'good');
}
