import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LACKS } from '../export/rules.js';

const repo = new URL('../', import.meta.url);
const read = f => fs.readFileSync(new URL(f, repo), 'utf8');
const locales = Object.fromEntries(fs.readdirSync(new URL('_locales', repo)).map(l => [l, JSON.parse(read(`_locales/${l}/messages.json`))]));
const slots = m => [...m.message.matchAll(/\$\d/g)].map(x => x[0]).sort();

test('every language has the same messages with the same values to fill in', () => {
  for (const [lang, messages] of Object.entries(locales)) {
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(locales.en).sort(), lang);
    for (const k in messages) { assert.ok(messages[k].message, `${lang} ${k}`); assert.deepEqual(slots(messages[k]), slots(locales.en[k]), `${lang} ${k}`); }
  }
});

test('no message ends in a full stop', () => {
  for (const [lang, messages] of Object.entries(locales)) for (const k in messages) assert.doesNotMatch(messages[k].message, /[.。]$/, `${lang} ${k}`);
});

test('every message used exists, and every message is used', () => {
  const used = new Set(LACKS);
  for (const f of ['app.js', 'copy.js', 'help.js', ...['export', 'ui'].flatMap(dir => fs.readdirSync(new URL(dir, repo)).map(f => `${dir}/${f}`))]) for (const m of read(f).matchAll(/\bt\('(\w+)'/g)) used.add(m[1]);
  for (const f of ['app.html', 'copy.html', 'help.html']) for (const m of read(f).matchAll(/data-(?:text|title|label)="(\w+)"/g)) used.add(m[1]);
  for (const m of read('manifest.json').matchAll(/__MSG_(\w+)__/g)) used.add(m[1]);
  assert.deepEqual([...used].sort(), Object.keys(locales.en).sort());
});
