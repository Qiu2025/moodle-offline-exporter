import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { documentText } from '../export/texts.js';

function zip(files) {
  const body = [], dir = []; let at = 0;
  for (const [name, text, stored] of files) {
    const n = Buffer.from(name), data = stored ? Buffer.from(text) : zlib.deflateRawSync(text);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(n.length, 26);
    const head = Buffer.alloc(46); head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(stored ? 0 : 8, 10); head.writeUInt32LE(data.length, 20); head.writeUInt16LE(n.length, 28); head.writeUInt32LE(at, 42);
    body.push(local, n, data); dir.push(head, n); at += 30 + n.length + data.length;
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16);
  return new Blob([...body, d, end]);
}

test('extracts text from Office documents, with slides in order', async () => {
  assert.equal(await documentText(zip([['ppt/slides/slide10.xml', '<a:p><a:t>diez</a:t></a:p>'], ['ppt/slides/slide2.xml', '<a:p><a:r><a:t>Oferta &amp; dem</a:t></a:r><a:r><a:t>anda</a:t></a:r></a:p><a:p><a:t>fin</a:t></a:p>'], ['ppt/notes.xml', 'no']]), 'a.pptx'), 'Oferta & demanda fin\fdiez');
  assert.equal(await documentText(zip([['word/document.xml', '<w:p><w:t xml:space="preserve">Hola </w:t><w:t>mundo&#x41;</w:t></w:p>', true]]), 'a.DOCX'), 'Hola mundoA');
});

test('returns no text for unreadable documents instead of failing', async () => {
  for (const [data, name] of [['garbage', 'a.docx'], ['', 'a.pptx'], ['x', 'a.zip'], [zip([['otro.xml', 'x']]), 'a.xlsx']]) assert.equal(await documentText(new Blob([data]), name), '');
  assert.equal(await documentText(zip([['word/document.xml', '&#xFFFFFFF;<w:t>a</w:t>']]), 'a.docx'), 'a');
  assert.equal(await documentText(new Blob(['  int  main ']), 'a.c'), 'int main');
});
