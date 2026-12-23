import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { REPORTED_REASONS } from '../export/rules.js';

const repo = new URL('../', import.meta.url);
const read = f => fs.readFileSync(new URL(f, repo), 'utf8');
const locales = Object.fromEntries(fs.readdirSync(new URL('_locales', repo)).map(l => [l, JSON.parse(read(`_locales/${l}/messages.json`))]));
const slots = m => [...m.message.matchAll(/\$\d/g)].map(x => x[0]).sort();

test('all languages have the same messages and placeholders', () => {
  for (const [lang, messages] of Object.entries(locales)) {
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(locales.en).sort(), lang);
    for (const k in messages) { assert.ok(messages[k].message, `${lang} ${k}`); assert.deepEqual(slots(messages[k]), slots(locales.en[k]), `${lang} ${k}`); }
  }
});

test('no message ends with a full stop', () => {
  for (const [lang, messages] of Object.entries(locales)) for (const k in messages) assert.doesNotMatch(messages[k].message, /[.。]$/, `${lang} ${k}`);
});

test('every message that is used exists, and none are unused', () => {
  const used = new Set(REPORTED_REASONS);
  for (const f of ['app.js', 'copy.js', 'help.js', ...['export', 'ui'].flatMap(dir => fs.readdirSync(new URL(dir, repo)).map(f => `${dir}/${f}`))]) for (const m of read(f).matchAll(/\bt\('(\w+)'/g)) used.add(m[1]);
  for (const f of ['app.html', 'copy.html', 'help.html']) for (const m of read(f).matchAll(/data-(?:text|title|label)="(\w+)"/g)) used.add(m[1]);
  for (const m of read('manifest.json').matchAll(/__MSG_(\w+)__/g)) used.add(m[1]);
  assert.deepEqual([...used].sort(), Object.keys(locales.en).sort());
});
