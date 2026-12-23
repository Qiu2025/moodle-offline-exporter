import { t } from '../i18n.js';

export const $ = id => document.getElementById(id);
export function make(tag, cls, ...inside) { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...inside.filter(x => x)); return e; }
export function makeIcon(id) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS(s.namespaceURI, 'use'); u.setAttribute('href', '#' + id); s.setAttribute('aria-hidden', 'true'); s.append(u); return s; }
// The content of a row. All lists use the same two columns: the item on the left and one detail on the right, such as why
// a file is missing or which section a new one belongs to
export const rowContent = (icon, text, note, cls) => [makeIcon(icon), make('span', 'pair ' + (cls || ''), make('b', '', text), note && make('small', '', note))];

// Shows only the first rows of a long list. => the button that shows the rest, to be placed below it, or null
export function collapseList(ul) {
  const rest = [...ul.children].slice(8);
  if (rest.length < 3) return null;
  const b = make('button', 'text', t('showAll', ul.children.length)); b.type = 'button';
  rest.forEach(li => { li.hidden = true; });
  b.onclick = () => { rest.forEach(li => { li.hidden = false; }); rest[0].tabIndex = -1; rest[0].focus({ preventScroll: true }); b.remove(); };
  return b;
}
