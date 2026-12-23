import { t } from '../i18n.js';
import { $, make } from './dom.js';
import { resetCourseFolder } from './folder.js';
import { formatDate } from './format.js';
import { loadHistory } from './history.js';
import { chosen, list, root } from './page.js';
import { showSelection } from './state.js';

// The list where the user chooses courses
export function listCourses() {
  const all = loadHistory();
  const boxes = list.map(([id, label]) => {
    const l = make('label', 'pick'), i = document.createElement('input'), last = all.find(e => e.root === root && e.id === id && !e.partial);
    i.type = 'checkbox'; i.checked = chosen.has(id); i.onchange = () => { if (i.checked) chosen.add(id); else chosen.delete(id); refresh(); };
    l.append(i, make('span', '', label));
    if (last) { const d = make('time', '', '✓ ' + formatDate(last.date)); d.title = t('lastSaved'); l.append(d); }
    $('list').append(l); return i;
  });
  const count = () => { $('picked').textContent = t('picked', chosen.size, list.length); $('all').textContent = chosen.size === list.length ? t('selectNone') : t('selectAll'); };
  const refresh = () => { count(); showSelection(); resetCourseFolder(); };
  $('all').onclick = () => { const on = chosen.size < list.length; list.forEach(([id], n) => { if (boxes[n].checked = on) chosen.add(id); else chosen.delete(id); }); refresh(); };
  $('count-all').hidden = list.length < 2; count();
}
