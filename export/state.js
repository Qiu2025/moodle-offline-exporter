import { BlockedError, normaliseEtag } from './common.js';
import { INDEX } from './search.js';
import { safeName } from './rules.js';

export const STATE = 'export-data.json';
export const LIBRARY = 'Moodle.html';
export const NO_INDEX = 'assets/search.html'; // never created: stands in for a search index that was not saved, so that the search says so

// The state that an earlier export saved in this folder, or null
/** @param {FileSystemDirectoryHandle} dir @returns {Promise<SavedState | null>} */
export async function readState(dir) {
  try { return JSON.parse(await (await (await dir.getFileHandle(STATE)).getFile()).text()); } catch { return null; }
}

// Where to save courses, given the folder the user chose. If it contains other files, they go to a subfolder.
// => null if it is the copy of a course other than `course`
export async function destinationFor(dir, course) {
  const own = await readState(dir);
  if (own) return own.course === course ? dir : null;
  let empty = true;
  for await (const [name, h] of dir) {
    empty = false;
    if (name === LIBRARY || (h.kind === 'directory' && await readState(h))) return dir;
  }
  return empty || /moodle/i.test(dir.name) ? dir : dir.getDirectoryHandle('Moodle', { create: true });
}

// What the previous export saved, and what this one has saved so far
export class ExportState {
  /** @type {Record<string, SavedFile>} */
  files = {};         // saved by this export, by key
  /** @type {Record<string, SavedFile>} */
  pending = {};       // saved by an export that was interrupted
  /** @type {Record<string, SavedFile>} */
  previousFiles = {}; // saved by every earlier export
  /** @type {SavedState | null} */
  lastExport = null;  // the last complete export. Derived from it: since (its date), previousPaths (of its files), previousPages (their keys)
  title = '';
  folder = ''; // folder name of the copy
  /** @type {string | undefined} */
  since;
  /** @type {string | null} */
  savedIndex = null; // path of the search index in the folder
  finished = false;

  // pages(): keys of the pages saved in this export
  /** @param {Pick<ExportParts, 'disk'> & { courseUrl: string; pages: () => string[] }} options */
  constructor({ disk, courseUrl, pages }) { this.disk = disk; this.courseUrl = courseUrl; this.pages = pages; }

  // The folder is named after the course. An existing one is used only if it is empty or holds an earlier export of
  // the same course; anything else is left untouched
  async open(parent, title) {
    this.title = title;
    const name = safeName(title, 50), own = await readState(parent);
    if (own?.course === this.courseUrl) { this.folder = parent.name; return this.useFolder(parent, own); } // the user chose the copy itself
    for (let n = 1; ; n++) {
      this.folder = n > 1 ? `${name} (${n})` : name;
      let dir, empty = true;
      try { dir = await parent.getDirectoryHandle(this.folder, { create: true }); }
      catch (e) { if (e.name === 'TypeMismatchError') continue; throw e; } // the name is taken by a file
      const saved = await readState(dir);
      for await (const _ of dir.keys()) { empty = false; break; }
      if (!empty && saved?.course !== this.courseUrl) continue;
      return this.useFolder(dir, saved);
    }
  }
  useFolder(dir, saved) {
    this.disk.root = dir; this.lastExport = saved?.complete ? saved : null; this.pending = saved?.pending || {}; this.previousFiles = { ...saved?.files, ...this.pending };
    if (this.lastExport) { this.since = saved.date; this.previousPaths = new Set(Object.values(saved.files || {}).map(f => f.path)); this.previousPages = new Set(saved.pages); }
    this.disk.owners = new Map(Object.entries(this.previousFiles).map(([key, f]) => [String(f.path).toLowerCase(), key]));
    // The search index has an unguessable name: websites uploaded to the course keep their scripts, and could otherwise
    // load it in a frame and read the user's grades
    this.savedIndex = INDEX.test(saved?.search) ? saved.search : null;
    this.index = this.savedIndex ?? `assets/search-${crypto.randomUUID()}.html`;
    this.lastSaved = Date.now();
    return this.save().catch(e => { if (!(e instanceof BlockedError)) throw e; }); // so that the folder is recognised even if this export is interrupted
  }
  // Until this export ends, the last complete one remains valid and new files are recorded separately, so that the next
  // export can still tell what is new
  async save() {
    if (this.refused) throw this.refused;
    const pages = () => [...new Set([...this.previousPages || [], ...this.pages()])];
    const now = this.lastExport && !this.finished ? { date: this.lastExport.date, complete: true, pages: this.lastExport.pages, files: this.lastExport.files, pending: { ...this.pending, ...this.files } }
      : { date: new Date().toISOString(), complete: !!this.finished, pages: pages(), files: { ...this.previousFiles, ...this.files } };
    try { await this.disk.write(STATE, JSON.stringify({ course: this.courseUrl, title: this.title, search: this.savedIndex || undefined, ...now })); }
    catch (e) { if (e instanceof BlockedError) this.refused = e; throw e; }
  }

  // Whether a file from an earlier export is still there, so that it need not be downloaded again
  async isReusable(old) {
    if (old.html || !String(old.path).startsWith('files/') || this.disk.usedPaths.has(old.path.toLowerCase())) return false;
    try { return (await (await this.disk.handle(old.path, false)).getFile()).size === old.size; } catch { return false; }
  }
  // Whether an interrupted export added or updated the file, and so never reported it. Its record also includes
  // files that already existed
  addedByInterruptedExport(key) {
    const now = this.pending[key], was = this.lastExport?.files?.[key];
    return !!now && !(was && was.path === now.path && was.size === now.size && (!was.etag || !now.etag || normaliseEtag(was.etag) === normaliseEtag(now.etag)));
  }
}
