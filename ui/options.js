import { $ } from './dom.js';

// Options are remembered, except lessons and SCORM, which the user must confirm each time
for (const old of ['ext', 'about']) localStorage.removeItem(old); // of earlier versions
$('ext').checked = localStorage.others !== 'no'; $('cap').checked = !!localStorage.max; $('max').value = localStorage.max || 100;
$('ext').onchange = () => { localStorage.others = $('ext').checked ? '' : 'no'; };
export const limitMB = () => $('cap').checked && +$('max').value > 0 ? +$('max').value : 0;
const saveLimit = () => { if ($('cap').checked && !limitMB()) $('max').value = '100'; localStorage.max = limitMB() || ''; };
$('cap').onchange = saveLimit;
$('max').oninput = () => { $('cap').checked = +$('max').value > 0; saveLimit(); };
// A checkbox is not enough for something that can affect the user's grades: it shows the risks, and a button there confirms
const ask = on => { $('risks').hidden = !on; $('inter').closest('label').hidden = on; };
$('inter').onchange = () => { if ($('inter').checked) { $('inter').checked = false; ask(true); $('risk-no').focus(); } };
$('risk-no').onclick = $('risk-yes').onclick = e => { $('inter').checked = e.currentTarget === $('risk-yes'); ask(false); $('inter').focus(); };
