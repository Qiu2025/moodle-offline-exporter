// The text inside documents, for the search in the copy. Everything is read here, on the user's computer.

const MAX_FILE = 80 * 1048576, MAX_PART = 50 * 1048576, MAX_TEXT = 1500000, PATIENCE = 60000;
const PLAIN = /\.(txt|md|csv|tex|py|java|c|h|cpp|hpp|cs|js|ts|sql|r|m|sh|asm|s|vhd|vhdl|v|hs|ml|php|kt|go|rs)$/i;

// => the text, with \f between pages or slides; '' if there is none or it cannot be read
export async function documentText(blob, name) {
  if (blob.size > MAX_FILE) return '';
  const ext = (name.match(/\.(\w+)$/) || [])[1]?.toLowerCase();
  const read = ext === 'pdf' ? pdf : OFFICE[ext] ? b => office(b, OFFICE[ext]) : PLAIN.test(name) && blob.size < 1048576 ? b => b.text() : null;
  if (!read) return '';
  try { return tidy(await read(blob)); } catch { return ''; } // damaged or with a password: its name can still be found
}
const tidy = text => text.replace(/[^\S\f]+/g, ' ').replace(/ ?\f ?/g, '\f').trim().slice(0, MAX_TEXT);

// ---------- PDF ----------
const vendored = file => new URL(`../vendor/pdfjs/${file}`, import.meta.url).href;
let lib;
async function pdf(blob) {
  lib ??= import(vendored('pdf.min.mjs')).then(m => { m.GlobalWorkerOptions.workerSrc = vendored('pdf.worker.min.mjs'); return m; });
  const task = (await lib).getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false, disableFontFace: true, verbosity: 0 });
  const pages = []; let length = 0, late = false;
  const timer = setTimeout(() => { late = true; task.destroy(); }, PATIENCE); // what was read until then still counts
  try {
    const doc = await task.promise;
    for (let n = 1; n <= doc.numPages && length < MAX_TEXT; n++) {
      const page = await doc.getPage(n);
      const text = (await page.getTextContent()).items.map(i => (i.str || '') + (i.hasEOL ? ' ' : '')).join('').replace(/\f/g, ' ');
      pages.push(text); length += text.length; page.cleanup();
    }
  } catch (e) { if (!pages.length) throw e; }
  finally { clearTimeout(timer); if (!late) task.destroy(); }
  return pages.join('\f');
}

// ---------- Office: a ZIP with XML inside ----------
const OFFICE = {
  docx: /^word\/document\.xml$/, pptx: /^ppt\/slides\/slide(\d+)\.xml$/, xlsx: /^xl\/sharedStrings\.xml$/,
  odt: /^content\.xml$/, odp: /^content\.xml$/, ods: /^content\.xml$/,
};
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const xmlText = xml => xml.replace(/<\/(?:\w+:)?(?:p|h|si|page)>|<(?:\w+:)?(?:br|tab|line-break|s)\b[^>]*>/g, ' ').replace(/<[^>]*>/g, '')
  .replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (m, hex, dec, name) => { try { return name ? ENTITY[name] ?? m : String.fromCodePoint(hex ? parseInt(hex, 16) : +dec); } catch { return ''; } });

async function office(blob, wanted) {
  /** @type {[number, () => Promise<string>][]} */
  const parts = [];
  for (const [name, read] of await unzip(blob)) { const m = name.match(wanted); if (m) parts.push([+m[1] || 0, read]); }
  parts.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [, read] of parts) out.push(xmlText(await read()).replace(/\f/g, ' '));
  return out.join('\f');
}

// => [name, function that returns the content as text] of each file in a ZIP
/** @returns {Promise<[string, () => Promise<string>][]>} */
async function unzip(blob) {
  const tail = new DataView(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a ZIP');
  const at = tail.getUint32(end + 16, true), dir = new DataView(await blob.slice(at, at + tail.getUint32(end + 12, true)).arrayBuffer());
  /** @type {[string, () => Promise<string>][]} */
  const files = [];
  for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50;) {
    const u16 = o => dir.getUint16(p + o, true), u32 = o => dir.getUint32(p + o, true);
    const method = u16(10), size = u32(20), start = u32(42), n = u16(28);
    files.push([new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, n)), async () => {
      const head = new DataView(await blob.slice(start, start + 30).arrayBuffer());
      const from = start + 30 + head.getUint16(26, true) + head.getUint16(28, true), data = blob.slice(from, from + size);
      const stream = method === 8 ? data.stream().pipeThrough(new DecompressionStream('deflate-raw')) : data.stream();
      const chunks = []; let total = 0;
      for await (const c of stream) { total += c.length; if (total > MAX_PART) break; chunks.push(c); } // a tiny file can unpack to gigabytes
      return new Blob(chunks).text();
    }]);
    p += 46 + n + u16(30) + u16(32);
  }
  return files;
}
