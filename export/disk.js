import { t } from '../i18n.js';
import { DiskError, BlockedError, STALL_TIMEOUT, sameFile, withTimeout } from './common.js';

// Detects blocked files. Only used to open and close files, since an AbortError while writing means that the download was interrupted
const detectBlocked = work => work.catch(e => { throw e.name === 'AbortError' ? new BlockedError(t('blocked')) : e; });

// Reads and writes files in the folder of the copy
export class Disk {
  /** @type {FileSystemDirectoryHandle} */
  root = null;           // set once the folder is known
  dirs = new Map();      // path -> Promise of its handle
  usedPaths = new Set(); // paths in use, in lower case because Windows and macOS ignore case
  owners = new Map();    // path, in lower case -> key of the file it had in the previous export

  // inUse(key): whether this export already has a record for that file
  /** @param {Pick<ExportParts, 'stopper'> & { inUse: (key: string) => boolean }} options */
  constructor({ stopper, inUse }) { this.stopper = stopper; this.inUse = inUse; }

  async getDir(path) {
    if (!path) return this.root;
    if (!this.dirs.has(path)) {
      const i = path.lastIndexOf('/');
      this.dirs.set(path, this.getDir(i < 0 ? '' : path.slice(0, i)).then(d => d.getDirectoryHandle(path.slice(i + 1), { create: true })).catch(e => { this.dirs.delete(path); throw e; }));
    }
    return this.dirs.get(path);
  }
  async handle(path, create = true) {
    const i = path.lastIndexOf('/');
    return (await this.getDir(i < 0 ? '' : path.slice(0, i))).getFileHandle(path.slice(i + 1), { create });
  }
  async open(path) { return detectBlocked((await this.handle(path)).createWritable()); }
  close(writable) { return detectBlocked(writable.close()); }
  async write(path, data) {
    const once = () => withTimeout(STALL_TIMEOUT, this.attempt(async () => { // antivirus software can lock a file for a long time
      const w = await this.open(path);
      try { await w.write(data); await this.close(w); } catch (e) { await w.abort().catch(() => {}); throw e; }
    }));
    return once().catch(e => { if (e instanceof DiskError || e instanceof BlockedError) throw e; this.stopper.check(); return once(); })
      .catch(async e => { if (e instanceof BlockedError) await this.removeIfEmpty(path); throw e; });
  }
  async remove(path) { try { const i = path.lastIndexOf('/'); await (await this.getDir(path.slice(0, i < 0 ? 0 : i))).removeEntry(path.slice(i + 1)); } catch { /* it does not exist */ } }
  // A file rejected before it was moved into place leaves an empty one behind, unless there was an earlier version
  async removeIfEmpty(path) { if (await this.handle(path, false).then(h => h.getFile()).then(f => !f.size, () => false)) await this.remove(path); }
  // Distinguishes a file that cannot be saved from a disk that is full or unavailable
  async attempt(work) {
    try { return await work(); }
    catch (e) {
      if (e.name === 'QuotaExceededError') throw new DiskError(t('diskFull'));
      if (/^(NotAllowed|NotFound|InvalidState)Error$/.test(e.name)) {
        try { await this.root.keys().next(); await this.root.getDirectoryHandle('assets', { create: true }); } catch { throw new DiskError(t('folderLost')); }
      }
      throw e;
    }
  }
  // Reserves a unique path. key: the file it is for, which may reuse its path from the previous export
  uniquePath(path, key) {
    const free = p => {
      const low = p.toLowerCase(), owner = this.owners.get(low);
      return !this.usedPaths.has(low) && (!owner || owner === key || (key && sameFile(owner) === sameFile(key) && !this.inUse(owner)));
    };
    let p = path;
    const m = path.match(/^(.*?)(\.[^./]{1,8})?$/s);
    for (let n = 2; !free(p); n++) p = `${m[1]} (${n})${m[2] || ''}`;
    this.usedPaths.add(p.toLowerCase());
    return p;
  }
  // Whether a file already has exactly this content
  async hasContent(path, buf) {
    try {
      const file = await (await this.handle(path, false)).getFile(); if (file.size !== buf.byteLength) return false;
      const a = new Uint8Array(await file.arrayBuffer()), b = new Uint8Array(buf); return a.every((x, i) => x === b[i]);
    } catch { return false; }
  }
}
