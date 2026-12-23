// State shared by the modules of the export page
export const q = new URLSearchParams(location.search);
export const root = q.get('root');
const course = q.get('course');
// The user's courses: [id, name]. Kept in session storage rather than in the URL, which would be saved in the browser history
export const keepCourses = (at, courses) => { sessionStorage.list = JSON.stringify({ root: at, courses }); };
if (q.get('from')) {
  const got = await chrome.runtime.sendMessage(q.get('from')).catch(() => null);
  if (got) keepCourses(root, JSON.parse(got));
}
/** @type {[id: string, name: string][]} */
export let list = [];
try { const kept = JSON.parse(sessionStorage.list); if (kept.root === root) list = kept.courses; } catch { /* only the open course is offered */ }
if (course) list = [list.find(c => c[0] === course) || [course, q.get('name') || `Moodle ${course}`], ...list.filter(c => c[0] !== course)]; // the open course comes first
export const chosen = new Set((q.get('pick') || course || '').split(',').filter(id => list.some(c => c[0] === id)));

export const page = {
  name: '',     // what is being saved, or the title of the current step
  /** @type {FileSystemDirectoryHandle | null} */
  folder: null, // folder to save to
  /** @type {(() => void) | null} */
  view: null,   // opens the saved copy, once there is one
  // Each course is downloaded and then prepared for offline use, and each stage goes from 0 to 100
  /** @type {[id: string, name: string][]} */
  jobs: [],     // courses being saved: [id, name]
  nth: 0,       // index of the current one
  at: 0,        // index of its stage
  part: 0,      // progress of the stage
  best: 0,      // overall progress, for the bar at the end
};
