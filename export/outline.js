import { safeName } from './rules.js';

// The sections of the course and the activities in them, learned from the course page and the course index
export class Outline {
  /** @type {Map<string, string>} */
  sections = new Map(); // section id -> folder name
  /** @type {Map<string, { name: string, section: string | null }>} */
  cms = new Map();      // course module id -> { name, section }
  order = 0;

  learn(doc) {
    const text = el => { if (!el) return ''; const c = el.cloneNode(true); c.querySelectorAll('.accesshide,.sr-only,.visually-hidden').forEach(x => x.remove()); return c.textContent.replace(/\s+/g, ' ').trim(); };
    const section = (id, num, name) => {
      if (!id) return null;
      if (!this.sections.has(id)) {
        const n = /^\d+$/.test(num || '') ? num : String(this.order); this.order++;
        this.sections.set(id, safeName(`${n.padStart(2, '0')} - ${name || 'Section'}`, 40));
      }
      return id;
    };
    for (const s of doc.querySelectorAll('.courseindex-section[data-id]')) {
      const id = section(s.dataset.id, s.dataset.number, text(s.querySelector('[data-for="section_title"]')));
      for (const c of s.querySelectorAll('[data-for="cm"][data-id]')) {
        if (c.closest('.courseindex-section') === s && !this.cms.has(c.dataset.id)) this.cms.set(c.dataset.id, { name: text(c.querySelector('.courseindex-link')) || c.dataset.id, section: id });
      }
    }
    for (const s of doc.querySelectorAll('li.section[id^="section-"]')) {
      const id = section(s.dataset.id || s.id, s.dataset.number || s.id.slice(8), text(s.querySelector('.sectionname')) || s.getAttribute('aria-label'));
      for (const m of s.querySelectorAll('[id^="module-"]')) {
        const cmid = m.id.slice(7);
        if (/^\d+$/.test(cmid) && !this.cms.has(cmid)) this.cms.set(cmid, { name: m.querySelector('[data-activityname]')?.dataset.activityname || text(m.querySelector('.instancename')) || cmid, section: id });
      }
    }
  }
}
