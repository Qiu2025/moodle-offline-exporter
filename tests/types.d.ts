// Declarations for the type check only. Nothing in this file is part of the extension.

// ---------- The browser ----------
// What a selector returns depends on the page, so elements allow the properties of every kind that the code uses
type AnyElement = HTMLInputElement & Omit<HTMLAnchorElement & HTMLIFrameElement & HTMLDetailsElement & HTMLLinkElement & HTMLDialogElement, keyof HTMLInputElement>;
interface ParentNode {
  querySelector<K extends keyof HTMLElementTagNameMap>(tag: K): HTMLElementTagNameMap[K] | null;
  querySelector(selectors: string): AnyElement | null;
  querySelectorAll<K extends keyof HTMLElementTagNameMap>(tag: K): NodeListOf<HTMLElementTagNameMap[K]>;
  querySelectorAll(selectors: string): NodeListOf<AnyElement>;
}
interface Element { closest(selectors: string): AnyElement | null }
interface Document { getElementById(id: string): AnyElement | null }

// [title, path, section, text, course]; low: the title and the text as they are compared
type SearchEntry = string[] & { low?: [title: string, text: string] };
interface Window {
  M: any;       // Moodle, in its own pages
  MathJax: any;
  // Shared by the scripts of the offline copy: offline.js, theme-copy.js and, inside the extension, frame.js
  moText: Record<'missing' | 'online' | 'disabled' | 'search' | 'nothing' | 'lost' | 'page' | 'theme', string>;
  moCourses?: [folder: string, title: string, search: string][];
  moSearch: SearchEntry[] | null;
  moShell?: (file: string, then: (texts: SearchEntry[] | null) => void) => void;
  moTheme: () => void;
}
interface PerformanceEntry { readonly responseStatus?: number } // of a navigation
interface Response { giveUp?: () => void } // set by Network.get

// ---------- The export ----------
// A page or file of the course
interface Rec {
  key: string; // its address, without the parts that do not identify it
  status: 'queued' | 'done' | 'skipped' | 'failed';
  kind?: 'page' | 'file';
  mod?: string;      // type of activity
  cmid?: string;     // course module id
  section?: string;  // section id
  title?: string;
  path?: string;     // where it is in the copy
  url?: string;      // where the page was finally loaded from
  html?: string;     // of a page, until it is written
  text?: string;     // for the search
  alias?: string;    // key of the record that replaces this one after a redirect
  from?: Rec;        // the record it replaces
  external?: string; // address on another site that a URL activity leads to
  source?: string;   // where to download a file on another site
  label?: string;    // name for that file
  where?: string;    // page that links to it
  dest?: string;     // path reserved for a file
  main?: boolean;    // the file of a resource
  pack?: boolean;    // part of an uploaded website
  again?: boolean;   // already failed once
}
interface SavedFile { path: string; size: number; etag?: string; html?: boolean }
interface SavedState {
  course: string; title: string; date: string; complete: boolean;
  search?: string; pages?: string[]; files?: Record<string, SavedFile>; pending?: Record<string, SavedFile>;
}
interface Counts { pages: number; files: number; bytes: number; reused: number }
interface ExportReport {
  failed: [name: string, url: string, reason: string][];
  skipped: [name: string, url: string, reason: string][];
  fresh: [name: string, path: string, updated: boolean, section: string][];
  lost: [file: string, reason: string, effect: string][]; // files of the copy itself, and what does not work without them
}
interface ExportUi {
  title(text: string): void;
  log(message: string, icon?: string): void;
  stats(counts: Counts & { left: number; failed: number }): void;
  preparing(progress: number): void; // from 0 to 1
  pause(reason: 'login' | 'offline'): Promise<void>; // settles when it is worth trying again
  resume(): void;
}
// The modules of an export, which receive the ones they need
interface ExportParts {
  rules: import('../export/rules.js').Rules;
  stopper: import('../export/stopper.js').Stopper;
  net: import('../export/network.js').Network;
  disk: import('../export/disk.js').Disk;
  tabs: import('../export/tabs.js').Tabs;
  outline: import('../export/outline.js').Outline;
  state: import('../export/state.js').ExportState;
  reader: import('../export/search.js').DocumentReader;
  downloader: import('../export/downloader.js').Downloader;
  assets: import('../export/assets.js').Assets;
  report: ExportReport;
  count: Counts;
  ui: ExportUi;
}

// ---------- The export page ----------
// How the export of a course ended. Without ex, nothing was saved
interface Result {
  id: string; label: string;
  error?: string;
  ex?: import('../export/exporter.js').Exporter;
  partial?: boolean;  // stopped before it was complete
  folder?: string;
  since?: string;     // date of the previous export
  fresh?: number; failed?: number; skipped?: number;
}
interface HistoryEntry {
  root: string; id: string; name: string; date: string;
  folder?: string; pages?: number; files?: number; reused?: number; mb?: number;
  fresh?: number; failed?: number; partial?: boolean;
}
