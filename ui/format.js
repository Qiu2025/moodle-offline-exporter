import { t } from '../i18n.js';

export function formatDate(date) { return new Date(date).toLocaleDateString(document.documentElement.lang, { day: 'numeric', month: 'short', year: new Date(date).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); }
export const mb = bytes => (bytes / 1048576).toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 });
export const lines = (...all) => all.filter(Boolean).join('\n'); // one per line
export const courseCount = n => n === 1 ? t('oneCourse') : t('manyCourses', n);
export const pageCount = n => n === 1 ? t('onePage') : t('manyPages', n), fileCount = n => n === 1 ? t('oneFile') : t('manyFiles', n);
export const newCount = n => n === 1 ? t('oneNew') : t('manyNew', n);
export const missingCount = n => n === 1 ? t('oneMissing') : t('manyMissing', n), incompleteCount = n => n === 1 ? t('oneUnfinished') : t('manyUnfinished', n);
