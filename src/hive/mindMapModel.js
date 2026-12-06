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
  for (const i of ideas || []) add({ id: `idea:${i.key}`, kind: 'idea', label: short(i.title), full: i.title, cluster: 'Ideas', at: Date.parse(i.created_at) || 0, text: i.pitch || '', status: i.status, link: i.link || '', why: '' });
  for (const m of graph.moods || []) add({ id: m.id, kind: 'mood', label: m.word, full: `Feeling ${m.word}`, cluster: 'Moods', at: m.at, why: m.why, valence: m.valence, arousal: m.arousal });
  const have = (id) => nodes.has(id);
  const mine = (graph.edges || []).filter((e) => have(e.a) && have(e.b)).map((e) => ({ ...e, structural: false }));
  const edges = [...mine, ...struct.filter((e) => have(e.a) && have(e.b))];
  return { nodes: [...nodes.values()], byId: nodes, edges, trail: mine.slice().sort((a, b) => a.at - b.at) };
}

/** Which clusters start folded: with a small map, none; with a big one every cluster of more than 6 nodes, except the one holding the newest thing. */
export function defaultCollapsed(map) {
  if (map.nodes.length <= 60) return new Set();
  const size = new Map();
  for (const n of map.nodes) size.set(n.cluster, (size.get(n.cluster) || 0) + 1);
  const newest = [...map.nodes].sort((a, b) => b.at - a.at)[0];
  return new Set([...size].filter(([c, k]) => k > 6 && c !== newest?.cluster).map(([c]) => c));
}

/**
 * What to draw. `kinds` is the set of node kinds shown; `collapsed` the clusters folded into one node; `until` (ms) hides anything
 * newer, so the map can be walked in time order. Edges follow their ends: an edge between two folded clusters becomes one edge
 * (with a count); an edge inside one folded cluster disappears.
 */
export function visible(map, { kinds = new Set(KIND_ORDER), collapsed = new Set(), until = null, structure = true } = {}) {
  // Walking the trail: a thing is there once it existed, or once a link I recorded touches it.
  const touched = new Set(until == null ? [] : map.trail.filter((e) => e.at <= until).flatMap((e) => [e.a, e.b]));
  const shown = map.nodes.filter((n) => kinds.has(n.kind) && (until == null || n.at <= until || touched.has(n.id)));
  const ids = new Set(shown.map((n) => n.id));
  const rep = new Map(); const clusters = new Map();
  for (const n of shown) {
    if (collapsed.has(n.cluster)) {
      const cid = `cl:${n.cluster}`; rep.set(n.id, cid);
      if (!clusters.has(cid)) clusters.set(cid, { id: cid, kind: 'cluster', label: n.cluster, full: n.cluster, cluster: n.cluster, count: 0, at: n.at, kinds: {} });
      const c = clusters.get(cid); c.count++; c.at = Math.max(c.at, n.at); c.kinds[n.kind] = (c.kinds[n.kind] || 0) + 1;
    } else rep.set(n.id, n.id);
  }
  const outNodes = [...shown.filter((n) => !collapsed.has(n.cluster)), ...clusters.values()];
  const seen = new Map();
  for (const e of map.edges) {
    if (!ids.has(e.a) || !ids.has(e.b)) continue;
    if (e.structural && (!structure || e.at && until != null && e.at > until)) continue;
    if (!e.structural && until != null && e.at > until) continue;
    const a = rep.get(e.a); const b = rep.get(e.b);
    if (a === b) continue;
    const key = `${a}>${b}${e.structural ? 's' : ''}`;
    const old = seen.get(key);
    if (old) old.count++; else seen.set(key, { id: key, a, b, count: 1, structural: !!e.structural, kind: e.kind, why: e.why, edgeId: e.id });
  }
  return { nodes: outNodes, edges: [...seen.values()] };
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
