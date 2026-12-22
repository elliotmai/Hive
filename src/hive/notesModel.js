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

/* ---------- The pinboard (Notes.jsx Board) ---------- */

/** Paper colors, in picker order. The server keeps the same five (netlify/lib/hiveNotes.mjs). */
export const PAPERS = ['yellow', 'mint', 'coral', 'sky', 'lilac'];

const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

/** A note's paper: the one picked, else one chosen from its id (so it never changes between visits). */
export const paperOf = (n) => (PAPERS.includes(n?.color) ? n.color : PAPERS[0]);

/** A small fixed tilt in degrees (-3 to 3), from the id, so the board looks hand-pinned but never jumps. */
export const tiltOf = (id) => ((hash(`t${id}`) % 61) - 30) / 10;

/** Board geometry, in board units (1 unit = 1 px at 100%). */
export const NOTE_W = 150;
export const NOTE_H = 212; // the tallest a note gets on the board; longer ones show "+N more"
export const GAP = 18;
export const EDGE = 14;

/** How many grid columns fit a board this wide. */
export const columnsFor = (width) => Math.max(1, Math.floor((Math.max(0, width) - EDGE * 2 + GAP) / (NOTE_W + GAP)));

const overlaps = (a, b) => a.x < b.x + NOTE_W && b.x < a.x + NOTE_W && a.y < b.y + NOTE_H && b.y < a.y + NOTE_H;

/**
 * Where every note sits. A note with a spot (board_x/board_y, or `spots[id]`
 * for notes saved on this device) stays there; the rest fill grid cells in
 * order (pinned first, then newest) that no placed note covers, so pinned
 * notes take the top row of a fresh board. Returns [{ note, x, y, placed }].
 */
export function layoutBoard(notes, { columns = 2, spots = {} } = {}) {
  const out = [];
  const taken = [];
  const free = [];
  for (const n of notes) {
    const s = spots[n.id] || (n.board_x != null && n.board_y != null ? { x: n.board_x, y: n.board_y } : null);
    if (s && Number.isFinite(+s.x) && Number.isFinite(+s.y)) { const r = { note: n, x: +s.x, y: +s.y, placed: true }; out.push(r); taken.push(r); }
    else free.push(n);
  }
  let cell = 0;
  for (const n of sortNotes(free)) {
    for (;;) {
      const r = { x: EDGE + (cell % columns) * (NOTE_W + GAP), y: EDGE + Math.floor(cell / columns) * (NOTE_H + GAP) };
      cell += 1;
      if (!taken.some((t) => overlaps(t, r))) { const p = { note: n, ...r, placed: false }; out.push(p); taken.push(p); break; }
    }
  }
  return out;
}

/** The board's size: everything on it plus room to drop a note past the edge. */
export function boardSize(items, { width = 0, height = 0 } = {}) {
  let w = width, h = height;
  for (const i of items) { w = Math.max(w, i.x + NOTE_W + EDGE + NOTE_W / 2); h = Math.max(h, i.y + NOTE_H + EDGE + NOTE_H / 2); }
  return { w: Math.ceil(w), h: Math.ceil(h) };
}

/** Keep a dragged note on the board (no negative spots). */
export const clampSpot = (x, y) => ({ x: Math.round(Math.max(0, x)), y: Math.round(Math.max(0, y)) });

/** Tidy: every note back in the grid, in order. Returns the moves and the undo moves. */
export function tidyMoves(notes) {
  const mine = notes.filter((n) => n.mine !== false);
  return {
    moves: mine.map((n) => ({ id: n.id, x: null, y: null })),
    undo: mine.map((n) => ({ id: n.id, x: n.board_x ?? null, y: n.board_y ?? null })),
  };
}

/* ---------- The card drawer (notesDrawer/scene.js) ---------- */

/** Names for the five papers (the server keeps yellow, mint, coral, sky, lilac; they are drawn as these muted colors). */
export const PAPER_NAMES = { yellow: 'Ivory', mint: 'Sage', coral: 'Clay', sky: 'Mist', lilac: 'Lilac' };

/** The notes a drawer shows: not archived, in the open drawer (a label, or '' for all), pinned first then newest. */
export function drawerCards(notes, { label = '' } = {}) {
  return sortNotes(filterNotes(notes, { label, archived: false }));
}

/** Drawers are the labels in use, most used first, after "All notes". */
export function drawersOf(notes) {
  const live = notes.filter((n) => !n.archived);
  const count = new Map();
  for (const n of live) for (const l of n.labels || []) count.set(l, (count.get(l) || 0) + 1);
  const named = [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([key, n]) => ({ key, name: key, count: n }));
  return [{ key: '', name: 'All notes', count: live.length }, ...named];
}

const WHO = ['#9fc7c2', '#c9b79a', '#b3a9d6', '#d4a9a3', '#a9c4a0', '#9db9d6'];
const hue = (s) => WHO[hash(String(s)) % WHO.length];

/** One note as the drawer draws it: a checklist (its boxes, plus any plain lines) or plain text. */
export function cardOf(n) {
  const lines = bodyLines(n.body || '').filter((l) => l.box || l.text.trim());
  const list = lines.some((l) => l.box);
  const owner = n.mine ? 'Me' : (n.owner || '?');
  return {
    id: n.id,
    title: n.title || (list ? '' : lines[0]?.text) || '',
    list,
    lines: lines.map((l) => ({ t: l.text, box: l.box, done: l.done })),
    body: n.title ? lines.map((l) => l.text).join('\n') : lines.slice(1).map((l) => l.text).join('\n'),
    color: paperOf(n),
    labels: n.labels || [],
    pinned: Boolean(n.pinned),
    who: { i: String(owner).slice(0, 1).toUpperCase(), c: n.mine ? '#a9d6d2' : hue(owner) },
  };
}
