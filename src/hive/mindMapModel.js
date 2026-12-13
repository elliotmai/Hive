/*
 * Wren's mind map, as data (the picture is MindMap.jsx; this file is apart from React so it can be tested).
 *
 * Nodes: interests (with the Science / Nature / ... tree as their cluster), the notebook notes under them, wants (with a percentage),
 * asks, bench ideas and moods. Edges: the trains of thought Wren records as it thinks (claude.graph.* facts: what led to what, with a
 * one-line reason), plus plain structure (a topic inside an interest, a note in its interest) drawn fainter and never listed in the trail.
 * Collapsing folds a whole cluster into one node so 100+ nodes stay readable.
 */

export const KIND_LABEL = { interest: 'Interest', note: 'Note', want: 'Want', ask: 'Ask', idea: 'Idea', mood: 'Mood', cluster: 'Group' };
export const KIND_ORDER = ['interest', 'note', 'want', 'ask', 'idea', 'mood'];
export const EDGE_WORD = { led_to: 'led to', spawned: 'spawned', connects: 'connects to', felt: 'left me feeling', part_of: 'is part of' };

const day = (iso) => { const t = Date.parse(`${iso}T12:00:00`); return Number.isNaN(t) ? 0 : t; };
const short = (t, n = 34) => { const x = String(t || '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x; };
const clusterOf = (x) => [x.category || 'Other', x.sub].filter(Boolean).join(' / ');

/** Everything Wren has, as { nodes, byId, edges, trail } (all shown in full: nothing here is cut except the short label drawn on a node). */
export function buildMap({ studies = [], mind = null, ideas = [], graph = { edges: [], moods: [] }, now = Date.now() } = {}) {
  const nodes = new Map();
  const add = (n) => { if (!nodes.has(n.id)) nodes.set(n.id, n); return nodes.get(n.id); };
  const flat = studies.flatMap((x) => [x, ...(x.topics || [])]);
  const struct = [];
  for (const x of flat) {
    const cluster = clusterOf(x.category ? x : (studies.find((p) => (p.topics || []).some((t) => t.slug === x.slug)) || x));
    const first = [...(x.entries || [])].map((e) => e.date).sort()[0];
    add({ id: `interest:${x.slug}`, kind: 'interest', label: short(x.name), full: x.name, cluster, at: first ? day(first) : day(x.updated), level: x.level, why: x.why || '', known: x.known || '', next: x.next || '', slug: x.slug, entries: (x.entries || []).length });
  }
  for (const p of studies) for (const t of p.topics || []) struct.push({ id: `s:${p.slug}:${t.slug}`, a: `interest:${p.slug}`, b: `interest:${t.slug}`, kind: 'part_of', why: `${t.name} is a topic inside ${p.name}.`, at: 0, structural: true });
  for (const x of flat) {
    const owner = nodes.get(`interest:${x.slug}`);
    for (const e of x.entries || []) {
      const id = `note:${e.slug || x.slug}:${e.date}`;
      if (nodes.has(id)) continue;
      add({ id, kind: 'note', label: short(`${x.name}, ${e.date.slice(5)}`), full: `${x.name}, ${e.date}`, cluster: owner.cluster, at: day(e.date), text: e.text, sources: e.sources || [], slug: x.slug, date: e.date });
      struct.push({ id: `s:${id}`, a: id, b: owner.id, kind: 'part_of', why: `A notebook note on ${x.name}.`, at: day(e.date), structural: true });
    }
  }
  for (const w of mind?.wants || []) {
    const kind = w.kind === 'ask' ? 'ask' : 'want';
    add({ id: `want:${w.id}`, kind, label: short(w.text), full: w.text, cluster: kind === 'ask' ? 'Asks' : 'Wants', at: now - w.days * 86400000, p: w.p, why: w.why || '', status: w.status, note: w.note, trail: w.trail, ask: w.ask, wantKind: w.kind });
  }
  for (const i of (ideas || []).filter((x) => x.status !== 'retired')) add({ id: `idea:${i.key}`, kind: 'idea', label: short(i.title), full: i.title, cluster: 'Ideas', at: Date.parse(i.created_at) || 0, text: i.pitch || '', status: i.status, link: i.link || '', why: '' });
  for (const m of graph.moods || []) add({ id: m.id, kind: 'mood', label: m.word, full: `Feeling ${m.word}`, cluster: 'Moods', at: m.at, why: m.why, valence: m.valence, arousal: m.arousal });
  const have = (id) => nodes.has(id);
  const mine = (graph.edges || []).filter((e) => have(e.a) && have(e.b)).map((e) => ({ ...e, structural: false }));
  const edges = [...mine, ...struct.filter((e) => have(e.a) && have(e.b))];
  return { nodes: [...nodes.values()], byId: nodes, edges, trail: mine.slice().sort((a, b) => a.at - b.at) };
}

/** The ranges the map can be narrowed to, in milliseconds back from now (null = all time). */
export const RANGES = [{ id: 'all', label: 'All time', ms: null }, { id: 'week', label: 'Past week', ms: 7 * 86400000 }, { id: 'day', label: 'Past day', ms: 86400000 }];

/**
 * What is on screen. `kinds` is the set of node kinds shown; `since` (ms) keeps only things from then on (or touched by a link
 * recorded since); `until` (ms) hides anything newer, so the map can be walked in time order. Positions never depend on this
 * (see layoutMap), so filtering and replay never make things jump. Returns the shown node ids and shown edge ids.
 */
export function shownIds(map, { kinds = new Set(KIND_ORDER), since = null, until = null } = {}) {
  const touch = (from, to) => new Set(map.trail.filter((e) => (from == null || e.at >= from) && (to == null || e.at <= to)).flatMap((e) => [e.a, e.b]));
  const late = since == null ? null : touch(since, null);
  const early = until == null ? null : touch(null, until);
  const nodes = new Set(map.nodes.filter((n) => kinds.has(n.kind)
    && (since == null || n.at >= since || late.has(n.id))
    && (until == null || n.at <= until || early.has(n.id))).map((n) => n.id));
  const edges = new Set(map.edges.filter((e) => nodes.has(e.a) && nodes.has(e.b)
    && (e.structural || ((since == null || e.at >= since) && (until == null || e.at <= until)))).map((e) => e.id));
  return { nodes, edges };
}

/** Things matching what was typed: every word must appear somewhere in the name, reason, notes or group; names that start with it rank first. */
export function searchNodes(map, query, limit = 8) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out = [];
  for (const n of map.nodes) {
    const name = `${n.full} ${n.label}`.toLowerCase();
    const rest = `${n.cluster || ''} ${n.why || ''} ${n.known || ''} ${n.next || ''} ${n.text || ''} ${n.note || ''}`.toLowerCase();
    if (!words.every((w) => name.includes(w) || rest.includes(w))) continue;
    const score = words.reduce((t, w) => t + (name.startsWith(w) ? 4 : name.includes(w) ? 3 : 1), 0);
    out.push({ n, score });
  }
  return out.sort((a, b) => b.score - a.score || b.n.at - a.n.at).slice(0, limit).map((x) => x.n);
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const sunflower = (count, spacing) => Array.from({ length: count }, (_, i) => { const r = spacing * Math.sqrt(i + 0.5); return { x: r * Math.cos(i * GOLDEN), y: r * Math.sin(i * GOLDEN) }; });

/**
 * Where everything sits: a fixed picture that does not depend on any filter. Every group is a round region; inside it the
 * interests lie in a sunflower spiral (even spacing, no overlaps) and each interest's notes fan out around it, away from the
 * middle; the regions are packed together biggest first. Returns { pos: Map id -> {x,y}, halos: [{ cluster, x, y, r, count }] }.
 */
export function layoutMap(map, { gap = 44 } = {}) {
  const deg = new Map();
  for (const e of map.trail) { deg.set(e.a, (deg.get(e.a) || 0) + 1); deg.set(e.b, (deg.get(e.b) || 0) + 1); }
  const groups = new Map();
  for (const n of map.nodes) { if (!groups.has(n.cluster)) groups.set(n.cluster, []); groups.get(n.cluster).push(n); }
  const local = [];
  for (const [cluster, list] of groups) {
    const ids = new Set(list.map((n) => n.id));
    const notesOf = new Map();
    const lead = [];
    for (const n of list) {
      if (n.kind === 'note' && ids.has(`interest:${n.slug}`)) { const k = `interest:${n.slug}`; if (!notesOf.has(k)) notesOf.set(k, []); notesOf.get(k).push(n); } else lead.push(n);
    }
    lead.sort((a, b) => (b.kind === 'interest') - (a.kind === 'interest') || (deg.get(b.id) || 0) - (deg.get(a.id) || 0) || b.at - a.at);
    const spacing = lead.some((n) => n.kind === 'interest') ? 104 : lead.every((n) => n.kind === 'mood') ? 54 : 100;
    const pts = sunflower(lead.length, spacing);
    const pos = new Map(); let extent = 0;
    lead.forEach((n, i) => { pos.set(n.id, pts[i]); extent = Math.max(extent, Math.hypot(pts[i].x, pts[i].y)); });
    for (const [owner, notes] of notesOf) {
      const o = pos.get(owner); const out = Math.atan2(o.y, o.x);
      notes.sort((a, b) => a.at - b.at).forEach((n, i) => {
        const ring = Math.floor(i / 5); const inRing = Math.min(5, notes.length - ring * 5); const k = i - ring * 5;
        const ang = out + (k - (inRing - 1) / 2) * 0.62; const rad = 70 + ring * 42;
        const p = { x: o.x + rad * Math.cos(ang), y: o.y + rad * Math.sin(ang) };
        pos.set(n.id, p); extent = Math.max(extent, Math.hypot(p.x, p.y));
      });
    }
    local.push({ cluster, pos, r: extent + 92, count: list.length });
  }
  local.sort((a, b) => b.r - a.r || a.cluster.localeCompare(b.cluster));
  const placed = [];
  for (const c of local) {
    if (!placed.length) { c.x = 0; c.y = 0; } else {
      for (let s = 1; s < 40000; s++) {
        const d = 6 * Math.sqrt(s) * 3; const x = d * Math.cos(s * GOLDEN); const y = d * Math.sin(s * GOLDEN);
        if (placed.every((q) => Math.hypot(q.x - x, q.y - y) >= q.r + c.r + gap)) { c.x = x; c.y = y; break; }
      }
    }
    placed.push(c);
  }
  const pos = new Map();
  for (const c of local) for (const [id, p] of c.pos) pos.set(id, { x: c.x + p.x, y: c.y + p.y });
  return { pos, halos: local.map((c) => ({ cluster: c.cluster, x: c.x, y: c.y, r: c.r, count: c.count })) };
}

/** What led to this node and what it led to (Wren's own links only), oldest first. */
export function neighbors(map, id) {
  const mine = map.trail;
  return { from: mine.filter((e) => e.b === id), to: mine.filter((e) => e.a === id) };
}

/** The trail as steps to walk: Wren's recorded links in time order, each with both ends. */
export function trailSteps(map) {
  return map.trail.map((e) => ({ ...e, from: map.byId.get(e.a), to: map.byId.get(e.b) })).filter((s) => s.from && s.to);
}

/** The cluster names in a steady order for the folding controls: Science tree first, then the rest, then Wants, Asks, Ideas, Moods. */
export function clusterNames(map) {
  const names = [...new Set(map.nodes.map((n) => n.cluster))];
  const tail = ['Wants', 'Asks', 'Ideas', 'Moods'];
  return [...names.filter((c) => !tail.includes(c)).sort((a, b) => a.localeCompare(b)), ...tail.filter((c) => names.includes(c))];
}
