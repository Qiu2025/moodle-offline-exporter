import { t } from '../i18n.js';
import { Assets } from './assets.js';
import { DiskError, StopError, limiter } from './common.js';
import { Crawler } from './crawler.js';
import { Disk } from './disk.js';
import { Downloader } from './downloader.js';
import { viewerScript } from './library.js';
import { Network } from './network.js';
import { Outline } from './outline.js';
import { Rewriter } from './rewrite.js';
import { Rules } from './rules.js';
import { DocumentReader, INDEXES, pageText, searchPage } from './search.js';
import { ExportState, STATE } from './state.js';
import { Stopper } from './stopper.js';
import { Tabs } from './tabs.js';

// Exports one course: downloads it with the crawler, and then turns its pages into a copy that works offline
export class Exporter {
  title = ''; // course title
  /** @type {Counts} */
  count = { pages: 0, files: 0, bytes: 0, reused: 0 };
  /** @type {ExportReport} */
  report = { failed: [], skipped: [], fresh: [], lost: [] };

  // dir: the folder that holds the courses. maxMB: size limit, or 0. interactive: include lessons and SCORM. linked: save
  // public files on other sites
  /** @param {{ root: string, course: string, dir: FileSystemDirectoryHandle, maxMB?: number, interactive?: boolean, linked?: boolean, ui: ExportUi }} options */
  constructor({ root, course, dir, maxMB = 0, interactive = false, linked = false, ui }) {
    const { count, report } = this;
    const rules = new Rules(root, course), stopper = new Stopper(), outline = new Outline();
    const net = new Network({ rules, stopper, ui });
    /** @type {Disk} */ // these objects refer to each other, so their types cannot be inferred
    const disk = new Disk({ stopper, inUse: key => crawler.recs.has(key) });
    const tabs = new Tabs({ rules, stopper, interactive });
    /** @type {ExportState} */
    const state = new ExportState({ disk, courseUrl: rules.courseUrl, pages: () => [...crawler.recs.values()].filter(r => r.path && !r.path.startsWith('files/')).map(r => r.key) });
    const reader = new DocumentReader({ disk, idle: () => stopper.stopped || this.partial });
    const downloader = new Downloader({ net, disk, state, outline, reader, report, count, ui, add: (url, ctx) => crawler.add(url, ctx), maxBytes: maxMB * 1048576 });
    /** @type {Crawler} */
    const crawler = new Crawler({ rules, stopper, net, disk, tabs, outline, state, downloader, report, count, ui, interactive, linked, stop: () => this.stop(), progress: () => ui.stats({ ...count, left: crawler.left, failed: report.failed.length }) });
    const assets = new Assets({ rules, net, disk, ui, report });
    const rewriter = new Rewriter({ rules, assets, resolve: url => crawler.resolve(url), index: () => state.index });
    this.parent = dir; this.ui = ui; this.rules = rules; this.stopper = stopper; this.net = net; this.disk = disk; this.tabs = tabs; this.state = state;
    this.reader = reader; this.downloader = downloader; this.crawler = crawler; this.assets = assets; this.rewriter = rewriter; this.outline = outline;
  }

  stop(why) { this.stopper.stop(why); this.tabs.close(); this.crawler.wake(); }
  // The export was stopped, but the pages already downloaded are turned into a working copy
  finishEarly() { this.partial = true; this.stopper.reset(); this.ui.log(t('finishing')); }

  async run() {
    const me = await chrome.tabs.getCurrent();
    const closed = id => { if (this.tabs.ids.includes(id)) this.stop(t('tabClosed')); };
    chrome.tabs.onRemoved.addListener(closed);
    try {
      await this.tabs.guard([me.id], ['xmlhttprequest']);
      await this.net.ensureSession();
      await this.tabs.open(me?.windowId);
      chrome.power?.requestKeepAwake('system');
      await this.download();
      const pages = await this.prepare();
      await this.complete(pages);
      const { report, state } = this;
      return { partial: this.partial, folder: state.folder, since: state.since, fresh: report.fresh.length, failed: report.failed.length, skipped: report.skipped.length };
    } finally {
      chrome.tabs.onRemoved.removeListener(closed);
      if (this.disk.root && this.state.lastSaved < Infinity) await this.state.save().catch(() => {});
      this.stopper.stopped = true;
      chrome.power?.releaseKeepAwake();
      await this.tabs.close();
      await this.tabs.release();
    }
  }

  // Stage 1: every page and file
  async download() {
    const { crawler, rules } = this;
    // The course page comes first: its name and sections are needed to organise the files
    /** @type {Rec} */
    const first = { key: rules.courseUrl, kind: 'page', status: 'queued' };
    crawler.recs.set(first.key, first);
    await crawler.doPage(first, this.tabs.ids[0]); first.status = 'done';
    const doc = new DOMParser().parseFromString(first.html || '', 'text/html');
    const h1 = doc.querySelector('.page-header-headings h1, #page-header h1, h1')?.textContent.replace(/\s+/g, ' ').trim();
    this.title = h1 || first.title;
    await this.state.open(this.parent, this.title);
    this.ui.title(this.title);
    crawler.add(`${rules.root}/grade/report/user/index.php?id=${rules.course}`);
    try { await crawler.processQueue(); }
    catch (e) { // stopped: create a working copy from what was downloaded, unless a complete copy already exists
      if (!(e instanceof StopError) || this.state.lastExport) throw e;
      this.finishEarly();
      for (const r of [...crawler.queue, ...crawler.retryQueue]) this.report.failed.push([this.outline.cms.get(r.cmid)?.name || r.key, r.key, t('notReached')]);
    }
  }

  // Stage 2: pages that work offline. => their records
  async prepare() {
    const { ui, reader, disk, state } = this;
    await this.saveCopyFile('assets/offline.js', await viewerScript(t('copySearch')), t('lostMenus'));
    await this.saveCopyFile('assets/theme.js', await (await fetch(chrome.runtime.getURL('theme-copy.js'))).text(), t('lostTheme'));
    const documents = reader.pending.size, share = documents ? .4 : 0; ui.preparing(0);
    while (reader.pending.size) { // documents take longer to read than to download
      const [[, done]] = reader.pending; ui.preparing(share * (1 - reader.pending.size / documents) || .001);
      try { this.stopper.check(); await this.stopper.untilStopped(done); }
      catch (e) { if (!(e instanceof StopError) || state.lastExport) throw e; this.finishEarly(); break; } // only the search index will be incomplete
    }
    for (const path of ['assets/offline.js', 'assets/theme.js', state.index]) disk.usedPaths.add(path);
    await this.tabs.close(); // every page has been read
    const pages = [...this.crawler.recs.values()].filter(r => r.html);
    try { await this.writePages(pages, share); }
    catch (e) { // stopped: complete the pages without the images and styles that are still missing
      if (!(e instanceof StopError)) throw e;
      this.assets.skipDownloads = true; this.finishEarly();
      this.report.failed.push([t('asset'), '', t('notReached')]);
      await this.writePages(pages, share);
    }
    return pages;
  }
  // share: how much of the preparation is already done
  async writePages(pages, share) {
    const ready = part => this.ui.preparing(share + (1 - share) * part);
    const slot = limiter(6), jobs = pages.filter(r => r.html).map(rec => slot(async () => {
      this.stopper.check();
      let html = rec.html; // search covers what is in the copy, without the buttons and menus that were removed
      try { html = await this.rewriter.rewrite(rec.html, rec.url, rec.path); await this.disk.write(rec.path, html); }
      catch (e) { // a page that cannot be saved does not affect the others
        if (e instanceof StopError || e instanceof DiskError) throw e;
        this.stopper.check(); this.report.failed.push([rec.title, rec.key, e.message]); rec.path = null;
      }
      rec.text = pageText(html); rec.html = null;
      ready(pages.filter(r => !r.html).length / pages.length);
    }));
    try {
      await Promise.all(jobs);
      await this.assets.finish();
    } catch (e) { this.stopper.abort(e); await Promise.allSettled([...jobs, this.assets.settled()]); throw e; }
  }

  // The search index and the final state
  async complete(pages) {
    const { crawler, disk, state, report } = this;
    if (state.previousPages) for (const r of pages) if (r.path && !state.previousPages.has(r.key)) report.fresh.push([crawler.pageTitle(r), r.path, false, this.downloader.sectionOf(r)]);
    if (Object.keys(state.previousFiles).length && !state.savedIndex) await disk.remove('report.html'); // created by versions before 1.13.1
    state.savedIndex = await this.saveCopyFile(state.index, searchPage({ title: this.title, index: state.index, rows: crawler.indexRows() }), t('lostSearch')) ? state.index : null;
    const old = []; // indexes of earlier exports, or the empty one of this export if it was rejected
    try { for await (const name of (await disk.getDir('assets')).keys()) if (INDEXES.test(name) && 'assets/' + name !== state.savedIndex) old.push('assets/' + name); } catch { /* nothing was saved there */ }
    for (const path of old) await disk.remove(path);
    state.finished = !this.partial;
    await state.save().catch(e => { report.lost.push([STATE, e.message, t('lostState')]); });
    state.lastSaved = Infinity; // nothing else to record
  }
  // Saves a file of the copy itself, which still works without it except for what `lost` says. => whether it was saved
  async saveCopyFile(path, data, lost) {
    try { await this.disk.write(path, data); return true; }
    catch (e) { if (e instanceof StopError || e instanceof DiskError) throw e; this.report.lost.push([path, e.message, lost]); return false; }
  }
}
