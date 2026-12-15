/*
 * The Notes tool's plain functions (notesModel.test.js): checklists inside a
 * note's body, search, and the order cards are shown in.
 */

const ITEM = /^(\s*)[-*]\s\[( |x|X)\]\s?(.*)$/;

/** The body as lines: checklist lines carry { box: true, done, text }, others { box: false, text }. */
export function bodyLines(body) {
  return String(body || '').split('\n').map((line, i) => {
    const m = ITEM.exec(line);
    return m ? { i, box: true, done: m[2] !== ' ', text: m[3] } : { i, box: false, text: line };
  });
}

/** Tick or untick the checklist line at index `i`; returns the new body. */
export function toggleLine(body, i) {
  const lines = String(body || '').split('\n');
  const m = ITEM.exec(lines[i] ?? '');
  if (!m) return body;
  lines[i] = `${m[1]}- [${m[2] === ' ' ? 'x' : ' '}] ${m[3]}`;
  return lines.join('\n');
}

/** "3 of 5 done" for a checklist note, else ''. */
export function progressOf(body) {
  const boxes = bodyLines(body).filter((l) => l.box);
  if (!boxes.length) return '';
  return `${boxes.filter((l) => l.done).length} of ${boxes.length} done`;
}

/** Turn plain lines into a checklist (every non-empty line gets a box), or back to plain text. */
export function toggleChecklist(body) {
  const lines = bodyLines(body);
  const all = lines.filter((l) => l.text.trim() || l.box).every((l) => l.box);
  return lines.map((l) => (all ? (l.box ? l.text : l.text) : (l.box || !l.text.trim() ? (l.box ? `- [${l.done ? 'x' : ' '}] ${l.text}` : '') : `- [ ] ${l.text}`))).join('\n');
}

/** Notes that match every word typed (title, body, labels, owner), and the label filter. */
export function filterNotes(notes, { query = '', label = '', archived = false } = {}) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return notes.filter((n) => {
    if (Boolean(n.archived) !== archived) return false;
    if (label && !(n.labels || []).includes(label)) return false;
    const hay = `${n.title} ${n.body} ${(n.labels || []).join(' ')} ${n.owner || ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Pinned first, then most recently changed. */
export const sortNotes = (notes) => [...notes].sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || String(b.updated_at).localeCompare(String(a.updated_at)));

/** Every label in use, most used first. */
export function labelsIn(notes) {
  const n = new Map();
  for (const x of notes) for (const l of x.labels || []) n.set(l, (n.get(l) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([l]) => l);
}

/**
 * Smart add: turn a typed line into a note.
 *   gate code: 4417 #farm            title "gate code", body "4417", label farm
 *   list groceries: milk, eggs       a checklist with a box per item
 *   call the vet Monday !pin @household   !pin pins it, @household shares it
 * Without a colon a short line is the title and a long one is the body.
 * Returns { title, body, labels: [], pinned, shared, found } where `found`
 * lists what was recognized, for the preview.
 */
export function parseNoteSmart(text) {
  let s = ` ${String(text || '').trim()} `;
  const labels = [];
  let pinned = false;
  let shared = false;
  s = s.replace(/\s#([\w-]{1,30})(?=\s)/g, (_, l) => { if (!labels.includes(l.toLowerCase())) labels.push(l.toLowerCase()); return ' '; });
  s = s.replace(/\s!pin(?=\s)/i, () => { pinned = true; return ' '; });
  s = s.replace(/\s@(?:household|shared|share)(?=\s)/i, () => { shared = true; return ' '; });
  s = s.replace(/[ \t]+/g, ' ').trim();
  let title = '';
  let body = '';
  let checklist = false;
  const m = /^(list|checklist)\s+/i.exec(s);
  if (m) { checklist = true; s = s.slice(m[0].length); }
  const c = /^([^:\n]{1,80}?):\s+(.+)$/s.exec(s);
  if (c) { title = c[1].trim(); body = c[2].trim(); }
  else if (checklist) { title = ''; body = s; }
  else if (s.length <= 60) title = s;
  else body = s;
  if (checklist && body) body = body.split(/\s*(?:,|;|\n)\s*/).filter(Boolean).map((x) => `- [ ] ${x}`).join('\n');
  return { title, body, labels, pinned, shared, found: noteFound({ title, body, labels, pinned, shared }) };
}

/** What a note being added has, as short phrases for the preview. */
export function noteFound(n) {
  const found = [];
  const boxes = bodyLines(n.body).filter((l) => l.box).length;
  if (boxes) found.push(`Checklist of ${boxes}`);
  else if (n.title && n.body) found.push('Title and body');
  for (const l of n.labels || []) found.push(`#${l}`);
  if (n.pinned) found.push('Pinned');
  if (n.shared) found.push('Household can see');
  return found;
}
