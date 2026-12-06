/**
 * Hive Brain, as the Brain app sees it. Pure functions over the rows the
 * database lets this person read (row-level security decides what that is),
 * kept apart from React so they can be tested (brainModel.test.js).
 *
 *   system      planets (repos, projects, apps) with their sessions as moons
 *   galaxy      one system per household member, around their own sun
 *   firings     which lines to light up for recent events
 *   needsYou    work whose latest What's Next names YOU, not yet cleared
 *   usage       tokens, cost and sessions per day and per planet
 *   knowledgeBy what the brain knows, by subject, with its corrections
 */

export const PLANET = new Set(['repo', 'project', 'app', 'household']);
export const MOON = new Set(['session', 'chat', 'thread', 'task']);
const DAY = 86_400_000;

/** The name to show: a repo without its owner, everything else as titled. */
/* Apps shown under a name other than their repo's (by the repo name, lowercase). */
const RENAMED = { 'fridge-board': 'Hive' };

export function label(n) {
  if (!n) return '';
  const last = String(n.title || n.key || '').split('/').pop();
  if (RENAMED[last.toLowerCase()]) return RENAMED[last.toLowerCase()];
  if (n.kind === 'repo') return last;
  return n.title || n.key;
}

/**
 * Planets with moons. A session's planet is its nearest planet ancestor; one
 * with none (a thread holding many repos) goes on "Other work". Subagents
 * ride along with their session. Busiest planets first.
 */
/** A planet's name for matching: GalaxyFarm, galaxyfarm and elliotmai/GalaxyFarm are one; so are ticket-booth and ticketbooth. */
export const planetName = (n) => {
  const last = String(n?.title || n?.key || '').replace(/^[a-z]+:/i, '').split('/').pop().toLowerCase();
  return (RENAMED[last] ?? last).toLowerCase().replace(/\.github\.io$/, '').replace(/[^a-z0-9]/g, '');
};

export function system(nodes, edges = []) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const above = (n) => {
    for (let p = byId.get(n.parent_id), i = 0; p && i < 8; p = byId.get(p.parent_id), i++) {
      if (PLANET.has(p.kind)) return p;
    }
    return null;
  };
  // A chat or session with no project of its own rides with the work it
  // shares a link with: a project thread's chat goes where its session is.
  const byUrl = new Map();
  for (const n of nodes) {
    const u = n.attrs?.url;
    if (u && MOON.has(n.kind) && !byUrl.has(u) && above(n)) byUrl.set(u, above(n));
  }
  const planetOf = (n) => above(n) ?? (n.attrs?.url ? byUrl.get(n.attrs.url) ?? null : null);
  // One app can report under several names (repo:elliotmai/GalaxyFarm,
  // repo:elliotmai/galaxyfarm, app:galaxyfarm): they are one planet, named
  // ignoring case, owner and kind. A repo stands for the group, then an app.
  const KIND_RANK = { repo: 0, app: 1, project: 2, household: 3 };
  const same = new Map();
  for (const n of nodes) {
    if (!PLANET.has(n.kind)) continue;
    const k = planetName(n);
    const had = same.get(k);
    if (!had || KIND_RANK[n.kind] < KIND_RANK[had.kind] || (KIND_RANK[n.kind] === KIND_RANK[had.kind] && String(n.last_seen_at) > String(had.last_seen_at))) same.set(k, n);
  }
  const planets = new Map();
  const ensure = (p0) => {
    const p = p0.id === 'other' ? p0 : same.get(planetName(p0)) ?? p0;
    if (!planets.has(p.id)) planets.set(p.id, { node: p, moons: [], active: 0, last: p.last_seen_at });
    const pl = planets.get(p.id);
    if (p0.last_seen_at && (!pl.last || p0.last_seen_at > pl.last)) pl.last = p0.last_seen_at;
    return pl;
  };
  for (const n of nodes) if (PLANET.has(n.kind)) ensure(n);
  const other = { id: 'other', key: 'other', kind: 'project', title: 'Other work', last_seen_at: null };

  const moons = new Map();
  for (const n of nodes) {
    if (!MOON.has(n.kind)) continue;
    const pl = ensure(planetOf(n) ?? other);
    const m = { node: n, subs: [] };
    moons.set(n.id, m);
    pl.moons.push(m);
    if (n.status === 'working' || n.status === 'waiting') pl.active++;
    if (!pl.last || n.last_seen_at > pl.last) pl.last = n.last_seen_at;
  }
  for (const n of nodes) if (n.kind === 'subagent') moons.get(n.parent_id)?.subs.push(n);

  // An app with no sessions of its own rides on the repo that ships it
  // (the repo → app link), listed as one of its apps, not a planet.
  const ships = new Map();
  for (const e of edges) {
    const a = byId.get(e.src); const b = byId.get(e.dst);
    if (a?.kind === 'repo' && b?.kind === 'app') ships.set(b.id, a.id);
  }
  for (const [appId, repoId] of ships) {
    const app = planets.get(appId); const repo = planets.get(repoId);
    if (!app || !repo || app.moons.length) continue;
    (repo.apps ??= []).push(app.node);
    planets.delete(appId);
  }

  // A project only holds work: one left with none (its chats moved to their
  // real projects) is not a planet.
  for (const [id, pl] of planets) if (pl.node.kind === 'project' && !pl.moons.length && !pl.apps?.length) planets.delete(id);

  const rank = (a, b) => b.active - a.active || String(b.last ?? '').localeCompare(String(a.last ?? ''));
  for (const pl of planets.values()) pl.moons.sort((a, b) => String(b.node.last_seen_at).localeCompare(String(a.node.last_seen_at)));
  const out = [...planets.values()].filter((p) => p.node.id !== 'other' || p.moons.length);
  return out.sort(rank);
}

/**
 * Where each event's light travels: to the node it fired at, else up to its
 * parent (a session reporting to its repo). Only the last `windowMs`.
 */
export function firings(events, nodes, now, windowMs = 4000) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = [];
  for (const e of events) {
    const age = now - Date.parse(e.at);
    if (age < 0 || age > windowMs) continue;
    const to = e.to_node_id ?? byId.get(e.node_id)?.parent_id;
    if (to && byId.has(e.node_id)) out.push({ id: e.id, from: e.node_id, to, age, type: e.type });
  }
  return out;
}

/* Work that has ended (finished, failed): with no What's Next of its own, it asks nothing of anyone. */
const ENDED = new Set(['done', 'failed']);
/* An ask this old is marked stale on screen. It is never hidden: only an answer or Done ends it. */
export const STALE_MS = 3 * DAY;
/* Events that say a chat carried on (its Claude reported again), so the person must have answered. */
const QUIET = new Set(['learned', 'tool', 'subagent_start', 'subagent_stop', 'end']);

/** When this work was put on hold (newest attrs.held_at across its nodes), in ms; 0 when it isn't. */
export const heldSince = (members) => Math.max(0, ...members.map((m) => Date.parse(m.attrs?.held_at ?? '') || 0));

/** One piece of work can report as two nodes (a thread's session and its connector chat): they share a link. */
export const workKey = (n) => n?.attrs?.url || n?.id;

/* A YOU line that asks nothing ("Nothing right now.", "None"): a reporter's way of saying no one owes anything. */
const NOTHING_LINE = /^\s*(nothing|none|n\/a|no action|no next step|nothing (right now|for you|to do|needed|yet|from you))\b[\s.!]*$/i;
export const asksNothing = (e) => e?.next_owner === 'you' && NOTHING_LINE.test(String(e.next_line ?? ''));
const ownerOf = (e) => (asksNothing(e) ? 'nothing' : e.next_owner);

/* How close in time a linkless chat's ask and a linkless session's ask must be to be the same Claude asking twice. */
const TWIN_MS = 2 * 60 * 1000;

/**
 * workKey, plus the twins that have no link to share: a Claude Code session
 * run on a computer (no claude.ai address) that also reports through the
 * connector as a chat. When the chat's latest ask came within two minutes
 * of an ask from such a session of the same person, they are one piece of
 * work, so the person answering in the session answers the chat too.
 */
export function keyer(nodes, events) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const asks = new Map();
  for (const e of events) {
    if (e.next_owner !== 'you') continue;
    const n = byId.get(e.node_id);
    if (!n || n.attrs?.url || (n.kind !== 'chat' && n.kind !== 'session')) continue;
    if (!asks.has(n.id)) asks.set(n.id, []);
    asks.get(n.id).push(Date.parse(e.at));
  }
  const alias = new Map();
  for (const [id, times] of asks) {
    const chat = byId.get(id);
    if (chat.kind !== 'chat') continue;
    const last = Math.max(...times);
    let best = null;
    for (const [sid, st] of asks) {
      const s = byId.get(sid);
      if (s.kind !== 'session' || s.owner_id !== chat.owner_id) continue;
      const gap = Math.min(...st.map((t) => Math.abs(t - last)));
      if (gap <= TWIN_MS && (!best || gap < best.gap)) best = { sid, gap };
    }
    if (best) alias.set(id, best.sid);
  }
  return (n) => alias.get(n?.id) || workKey(n);
}

/**
 * Whose move it is on each piece of work: 'you', 'claude' or 'nothing',
 * by node id, with the event that decided it. The rules, so Needs you
 * empties as the person acts:
 *  - the newest What's Next owner wins, across every node of the same work
 *    (a thread's session and its connector chat count as one);
 *  - the person writing in a session reports owner 'claude' (muster's hook),
 *    which supersedes the YOU line they were answering;
 *  - a chat that reports anything again after a YOU line has moved on
 *    (its Claude only reports after the person answered): Claude's move;
 *  - clearing an item (attrs.cleared_at on any of the work's nodes) after
 *    its YOU line makes it nothing;
 *  - with no owner at all, the node's own status says (waiting is YOU);
 *  - a YOU line that asks nothing ("Nothing right now.") is owner 'nothing';
 *  - a computer's Claude Code session and the connector chat it reports as
 *    (no link to share) count as one when they asked within two minutes (keyer);
 *  - an ask the person put on hold (attrs.held_at, newer than any Done) is
 *    nobody's move for now: owner 'nothing' with `held: true`, so it leaves
 *    Needs you and every count but never disappears (heldAsks lists it).
 */
export function whoseMove(nodes, events) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const keyOf = keyer(nodes, events);
  const groups = new Map();
  for (const n of nodes) {
    if (!MOON.has(n.kind)) continue;
    const k = keyOf(n);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(n);
  }
  const owned = new Map();
  const after = new Map();
  for (const e of events) {
    const n = byId.get(e.node_id);
    if (!n || !MOON.has(n.kind)) continue;
    const k = keyOf(n);
    if (e.next_owner) {
      const had = owned.get(k);
      if (!had || e.at > had.at) owned.set(k, e);
    } else if (n.kind === 'chat' && !QUIET.has(e.type)) {
      const had = after.get(k);
      if (!had || e.at > had.at) after.set(k, e);
    }
  }
  const out = new Map();
  for (const [k, members] of groups) {
    let e = owned.get(k) ?? null;
    let owner;
    if (e) {
      owner = ownerOf(e);
      const later = after.get(k);
      if (owner === 'you' && later && later.at > e.at) { owner = 'claude'; e = later; }
      if (owner === 'you') {
        const cleared = Math.max(...members.map((m) => Date.parse(m.attrs?.cleared_at ?? '') || 0));
        if (cleared >= Date.parse(e.at)) owner = 'nothing';
      }
    }
    // With no What's Next to go on, a waiting status asks the person, until they mark it Done.
    const clearedAt = Math.max(...members.map((m) => Date.parse(m.attrs?.cleared_at ?? '') || 0));
    const heldAt = heldSince(members);
    for (const n of members) {
      let o = owner;
      // A finished conversation (its closing report, status done) whose last line promises Claude
      // something later (e.g. "release in the next batch") isn't Claude working: nobody is on it.
      if (o === 'claude' && e?.type === 'done' && ENDED.has(n.status)) o = 'nothing';
      if (!o) o = n.status === 'waiting' && !clearedAt ? 'you' : n.status === 'waiting' || ENDED.has(n.status) ? 'nothing' : 'claude';
      if (o === 'you' && heldAt > clearedAt) out.set(n.id, { owner: 'nothing', held: true, heldAt: new Date(heldAt).toISOString(), event: e });
      else out.set(n.id, { owner: o, event: e });
    }
  }
  return out;
}

/**
 * Everything outstanding for one person: each piece of their work whose
 * move is theirs (whoseMove), once per piece of work, however old. An ask
 * leaves only when the person answers it or marks it Done; a session's
 * container stopping (status done) doesn't end it. Asks older than
 * STALE_MS carry `stale: true` so screens can show them as old.
 * Without `me`, anyone's. Newest first, with the planet it belongs to.
 */
export function needsYou(nodes, events, me = null, now = Date.now()) {
  return asks(nodes, events, me, now, false);
}

/**
 * The asks this person put on hold: out of Needs you and every count, kept
 * here until they bring one back or mark it Done. Each item also has
 * `heldAt`. Newest ask first.
 */
export function heldAsks(nodes, events, me = null, now = Date.now()) {
  return asks(nodes, events, me, now, true);
}

function asks(nodes, events, me, now, held) {
  const moves = whoseMove(nodes, events);
  const keyOf = keyer(nodes, events);
  const planets = new Map(system(nodes).flatMap((p) => p.moons.map((m) => [m.node.id, p.node])));
  const best = new Map();
  for (const n of nodes) {
    if (!MOON.has(n.kind) || (me && n.owner_id !== me)) continue;
    const m = moves.get(n.id);
    if (held ? !m?.held : m?.owner !== 'you') continue;
    // An ask is as old as its own YOU line, not the session's later chatter.
    const at = m.event?.at ?? n.last_seen_at;
    const stale = Boolean(at && now - Date.parse(at) > STALE_MS);
    const k = keyOf(n);
    const item = { node: n, line: m.event?.next_line ?? null, at, stale, planet: planets.get(n.id) ?? null, ...(held ? { heldAt: m.heldAt } : {}) };
    const had = best.get(k);
    // Show the node that asked (it holds the YOU line), else the most recent.
    const better = !had || (m.event && m.event.node_id === n.id && had.node.id !== m.event.node_id) ||
      (!(m.event && had.node.id === m.event.node_id) && String(n.last_seen_at) > String(had.node.last_seen_at));
    if (better) best.set(k, item);
  }
  return combineAsks([...best.values()].sort((a, b) => String(b.at).localeCompare(String(a.at))));
}

/* Words that carry meaning, for telling whether two asks are the same ask. */
const STOP = new Set(['the', 'and', 'then', 'once', 'after', 'tell', 'what', 'with', 'your', 'you', 'this', 'that', 'from', 'for', 'into', 'open', 'check', 'when', 'its', 'are', 'how', 'say', 'says', 'show', 'shows', 'deploy', 'deployed', 'finishes', 'live']);
const words = (t) => new Set(String(t ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2));
const meaning = (t) => new Set([...words(t)].filter((w) => !STOP.has(w)));
const overlap = (a, b) => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / (a.size + b.size - n);
};
const contained = (a, b) => {
  if (!a.size) return 0;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / a.size;
};
const sameAsk = (a, b) => {
  const la = String(a.line ?? '').trim().toLowerCase();
  const lb = String(b.line ?? '').trim().toLowerCase();
  if (la && la === lb) return true;
  // One ask quoting the other (a newer thread repeating an old item's line).
  const [short, long] = la.length <= lb.length ? [la, lb] : [lb, la];
  const ms = meaning(short);
  if (ms.size >= 2 && contained(words(short), words(long)) >= 0.75 && contained(ms, meaning(long)) === 1) return true;
  // Close wording, and the same app or a title in common: one ask reported twice
  // (a thread and the chat about it, or old work picked up by a newer thread).
  if (overlap(words(la), words(lb)) < 0.5) return false;
  const samePlanet = a.planet && b.planet && a.planet.id === b.planet.id && a.planet.id !== 'other';
  return samePlanet || overlap(meaning(a.node.title), meaning(b.node.title)) > 0 ||
    overlap(meaning(la), meaning(lb)) >= 0.6;
};

/**
 * Asks that are the same ask reported from more than one place, as one item:
 * the newest stands, and `nodes` holds every node it covers, so Done clears
 * them all. Each item's `nodes` starts with its own node.
 */
export function combineAsks(items) {
  const out = [];
  for (const it of items) {
    const into = out.find((o) => sameAsk(o, it));
    if (into) into.nodes.push(it.node);
    else out.push({ ...it, nodes: [it.node] });
  }
  return out;
}

/**
 * The rows the Needs you count works from, kept between looks: a refresh adds
 * what changed (`add`: { nodes, events }) instead of reading everything again.
 * Rows merge by id, newest copy winning; events older than `recentDays` stay
 * only if they carry a What's Next line, and none outlive `askDays`.
 */
export function foldWaiting(prev, add, now = Date.now(), { recentDays = 4, askDays = 60 } = {}) {
  const nodes = new Map(prev?.nodes ?? []);
  for (const n of add.nodes ?? []) nodes.set(n.id, { ...nodes.get(n.id), ...n });
  const events = new Map(prev?.events ?? []);
  for (const e of add.events ?? []) events.set(e.id, e);
  const recent = new Date(now - recentDays * 86_400_000).toISOString();
  const asks = new Date(now - askDays * 86_400_000).toISOString();
  for (const [id, e] of events) {
    if (String(e.at) < asks || (String(e.at) < recent && !e.next_owner)) events.delete(id);
  }
  return { nodes, events };
}

/**
 * How many things wait on this person: outstanding work plus messages sent
 * to them that they haven't read. The number on the Brain app and its tab.
 */
export function waitingCount(nodes, events, messages, me, now = Date.now()) {
  if (!me) return 0;
  return needsYou(nodes, events, me, now).length + messages.filter((m) => m.to_user === me && !m.read_at).length;
}

/* A title that is reporter markup (a project thread's raw "<wake …>" line), not words. */
const MARKUP = /^\s*<[a-z-]+[\s>]/i;
const MADE_UP = /^(desktop|documents|downloads|home|user|claude|[a-z]:?|~) session$/i;

/**
 * Nodes with a title a person can read: one that came through as markup
 * gets the first thing its session said instead, else "<planet> session".
 */
export function readableTitles(nodes, events) {
  // A hook names a session it knows nothing about after its folder ("Desktop
  // session"); that says nothing, so it is renamed like an unnamed one.
  const madeUp = (n) => n.kind === 'session' && n.attrs?.source === 'claude-code' && (MADE_UP.test(n.title ?? '') || (!n.parent_id && /^\S+ session$/i.test(n.title ?? '')));
  const unreadable = (n) => MARKUP.test(n.title ?? '') || madeUp(n) || ((MOON.has(n.kind) || n.kind === 'subagent') && (!n.title || n.title === n.key));
  const bad = nodes.filter(unreadable);
  if (!bad.length) return nodes;
  const first = new Map();
  for (const e of events) {
    if (!e.summary || e.private) continue;
    const had = first.get(e.node_id);
    if (!had || e.at < had.at) first.set(e.node_id, e);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return nodes.map((n) => {
    if (!unreadable(n)) return n;
    if (n.kind === 'subagent') return { ...n, title: n.attrs?.agent ? `Subagent (${n.attrs.agent})` : 'Subagent' };
    // The work it shares a link with names it best (a thread's own title).
    const twin = n.attrs?.url && nodes.find((x) => x.id !== n.id && x.attrs?.url === n.attrs.url && MOON.has(x.kind) && !unreadable(x));
    if (twin) return { ...n, title: twin.title };
    const said = first.get(n.id)?.summary?.split(/(?<=[.!?])\s/)[0];
    const parent = byId.get(n.parent_id);
    const title = said ? (said.length > 90 ? `${said.slice(0, 89)}…` : said) : `${parent ? label(parent) : 'Claude'} session`;
    return { ...n, title };
  });
}

/** Where to jump to a node: its own link, a subagent's session's, a repo on GitHub. */
export function linkFor(n, nodes = []) {
  if (!n) return null;
  const ok = (u) => (typeof u === 'string' && /^https:\/\/(claude\.ai|github\.com)\//.test(u) ? u : null);
  if (ok(n.attrs?.url)) return ok(n.attrs.url);
  if (n.kind === 'subagent') return linkFor(nodes.find((x) => x.id === n.parent_id), nodes);
  if (n.kind === 'repo') {
    const r = String(n.title || n.key).replace(/^repo:/, '');
    return /^[\w.-]+\/[\w.-]+$/.test(r) ? `https://github.com/${r}` : null;
  }
  if (n.kind === 'task' && n.attrs?.commit) {
    const repo = nodes.find((x) => x.id === n.parent_id);
    const r = repo && linkFor(repo, nodes);
    return r?.startsWith('https://github.com/') ? `${r}/commit/${n.attrs.commit}` : null;
  }
  return null;
}

const dayKey = (t) => new Date(t).toISOString().slice(0, 10);

/**
 * Tokens, cost and sessions over the last `days` days: per day (oldest
 * first, every day present), per planet (most tokens first) and in total.
 */
export function usage(events, nodes, now, days = 14) {
  const since = now - days * DAY;
  const planetOf = new Map(system(nodes).flatMap((p) => [[p.node.id, p.node], ...p.moons.flatMap((m) => [[m.node.id, p.node], ...m.subs.map((s) => [s.id, p.node])])]));
  const perDay = new Map();
  for (let i = days - 1; i >= 0; i--) perDay.set(dayKey(now - i * DAY), { day: dayKey(now - i * DAY), tokens: 0, cost: 0, sessions: new Set() });
  const perPlanet = new Map();
  const total = { tokens: 0, cost: 0, sessions: new Set(), events: 0 };
  for (const e of events) {
    const t = Date.parse(e.at);
    if (!(t >= since && t <= now)) continue;
    const d = perDay.get(dayKey(t));
    const tokens = Number(e.tokens) || 0;
    const cost = Number(e.cost_usd) || 0;
    total.events++;
    total.tokens += tokens; total.cost += cost; total.sessions.add(e.node_id);
    if (d) { d.tokens += tokens; d.cost += cost; d.sessions.add(e.node_id); }
    const p = planetOf.get(e.node_id);
    if (p) {
      const row = perPlanet.get(p.id) ?? { node: p, tokens: 0, cost: 0, sessions: new Set() };
      row.tokens += tokens; row.cost += cost; row.sessions.add(e.node_id);
      perPlanet.set(p.id, row);
    }
  }
  const count = (r) => ({ ...r, sessions: r.sessions.size });
  return {
    days: [...perDay.values()].map(count),
    planets: [...perPlanet.values()].map(count).sort((a, b) => b.tokens - a.tokens || b.sessions - a.sessions),
    total: count(total),
  };
}

/**
 * Facts by subject. Each subject shows what is believed now (current, or
 * disputed when it contradicts a sourced fact) with what it replaced, oldest
 * last. Facts without a subject stand alone. Grouped by the subject's first
 * part (hive.supabase.region → hive).
 */
export function knowledgeBy(rows) {
  const subjects = new Map();
  for (const k of rows) {
    const s = k.subject || `#${k.id}`;
    const g = subjects.get(s) ?? { subject: k.subject || null, now: [], history: [] };
    (k.status === 'superseded' ? g.history : g.now).push(k);
    subjects.set(s, g);
  }
  const groups = new Map();
  for (const g of subjects.values()) {
    if (!g.now.length) continue; // only replaced versions visible: nothing to show as true
    g.now.sort((a, b) => (a.status === 'current' ? -1 : 1) - (b.status === 'current' ? -1 : 1) || String(b.created_at).localeCompare(String(a.created_at)));
    g.history.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const top = g.subject ? g.subject.split('.')[0] : 'notes';
    if (!groups.has(top)) groups.set(top, []);
    groups.get(top).push(g);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, items]) => ({
    name,
    items: items.sort((a, b) => String(a.subject ?? '').localeCompare(String(b.subject ?? ''))),
  }));
}

/** "3m", "2h", "5d": how long ago, for a list that is read at a glance. */
export function ago(at, now) {
  const s = Math.max(0, Math.round((now - Date.parse(at)) / 1000));
  if (!Number.isFinite(s)) return '';
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/** 1,234 → "1.2k", 3,400,000 → "3.4M". */
export function compact(n) {
  const v = Number(n) || 0;
  if (v < 1000) return String(Math.round(v));
  if (v < 1e6) return `${(v / 1e3).toFixed(v < 1e4 ? 1 : 0)}k`;
  return `${(v / 1e6).toFixed(v < 1e7 ? 1 : 0)}M`;
}

/**
 * Where everything sits in the solar view, `t` seconds in. Planets circle
 * the household on rings (busiest closest); moons circle their planet.
 * Returns a Map of node id → {x, y, r}. Size is the square's side.
 */
/** A planet's radius: bigger the more sessions it has. */
const planetR = (p) => Math.min(20, 9 + Math.sqrt(p.moons.length) * 2.4);
/**
 * Half the width of a planet's lane: its ring, its moons and their satellites
 * at their widest (a focused planet's three moon rings), so no two lanes touch.
 */
const laneHalf = (p) => { const r = planetR(p); return Math.max(r * 2.35, r + 27); };
const SUN_R = 22;
const LANE_GAP = 12;
const SUN_GAP = 30;
const EDGE = 24;

/** The orbit radius of each planet, each in its own lane, for a sun of radius `sun`. */
function orbits(planets, sun) {
  const out = [];
  let edge = sun + SUN_GAP;
  for (const p of planets) {
    const h = laneHalf(p);
    out.push(edge + h);
    edge += 2 * h + LANE_GAP;
  }
  return out;
}

/** The side of the smallest square that holds a system with every planet in its own lane. */
export function systemSpan(planets) {
  if (!planets.length) return 2 * (SUN_R + SUN_GAP + EDGE);
  const r = orbits(planets, SUN_R);
  return Math.ceil(2 * (r[r.length - 1] + laneHalf(planets[planets.length - 1]) + EDGE));
}

/**
 * Lay out one solar system in a square of `size` (at least systemSpan). Every
 * planet has an orbit of its own, and its lane (wide enough for its rings,
 * moons and satellites, even opened) never touches the next, so no two orbits
 * cross or overlap. Lanes spread out to fill a bigger square. Inner planets
 * go round faster, as real ones do.
 */
export function layout(planets, size, t = 0, { focus = null } = {}) {
  const c = size / 2;
  const pos = new Map();
  const sun = SUN_R;
  pos.set('sun', { x: c, y: c, r: sun });
  const base = orbits(planets, sun);
  const outer = planets.length ? base[base.length - 1] + laneHalf(planets[planets.length - 1]) : 0;
  // Extra room is shared out as wider gaps between lanes, never wider lanes.
  const room = Math.max(0, c - EDGE - outer);
  const extra = planets.length > 0 ? room / planets.length : 0;
  planets.forEach((p, i) => {
    const radius = base[i] + extra * (i + 0.5);
    const speed = 0.03 * Math.pow(base[0] / radius, 1.5);
    const a = i * 2.39996 + t * speed;
    const pr = planetR(p);
    const x = c + radius * Math.cos(a);
    const y = c + radius * Math.sin(a);
    pos.set(p.node.id, { x, y, r: pr, orbit: radius, lane: laneHalf(p) });
    // A focused planet opens up: up to 36 moons, twelve to a ring, far enough
    // apart to tap and label once zoomed in.
    const open = p.node.id === focus;
    const shown = p.moons.slice(0, open ? MOONS_OPEN : MOONS_SHUT);
    shown.forEach((m, j) => {
      const ringN = open ? Math.floor(j / 12) : 0;
      const onThis = open ? Math.min(12, shown.length - ringN * 12) : shown.length;
      const mr = open ? pr + 8 + ringN * 7 : pr + 9 + (j % 2) * 7;
      const ma = (2 * Math.PI * (open ? j % 12 : j)) / onThis + ringN * 0.26 + t * (open ? 0.05 : 0.25);
      pos.set(m.node.id, { x: x + mr * Math.cos(ma), y: y + mr * Math.sin(ma), r: open ? 2.2 : 3.5, a: ma });
      m.subs.forEach((s, k) => pos.set(s.id, { x: x + (mr + 3) * Math.cos(ma + 0.12 * (k + 1)), y: y + (mr + 3) * Math.sin(ma + 0.12 * (k + 1)), r: open ? 1 : 1.8, a: ma + 0.12 * (k + 1) }));
    });
  });
  return pos;
}

export const MOONS_SHUT = 12;
export const MOONS_OPEN = 36;

/**
 * Zoom by `factor` about the point (px, py) on screen, keeping that point
 * still. A view is { x, y, k }: content drawn at (x + k·u, y + k·v).
 */
export function zoomAt(view, factor, px, py, min = 0.6, max = 12) {
  const k = Math.min(max, Math.max(min, view.k * factor));
  const f = k / view.k;
  return { k, x: px - (px - view.x) * f, y: py - (py - view.y) * f };
}

/** The view that centers content point (u, v) at zoom k in a square of `size`. */
export function centerOn(u, v, k, w, h = w) {
  return { k, x: w / 2 - u * k, y: h / 2 - v * k };
}

/** A session's latest events, newest first. */
export function eventsFor(events, nodeId, n = 8) {
  return events.filter((e) => e.node_id === nodeId).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, n);
}

/** Only what is running: planets keep their working and waiting moons; planets with none drop out. */
export function onlyActive(planets) {
  return planets
    .map((p) => ({ ...p, moons: p.moons.filter((m) => m.node.status === 'working' || m.node.status === 'waiting') }))
    .filter((p) => p.moons.length);
}

/**
 * Messages as the Needs you list shows them, newest first: each with who it
 * is from and to (by name, "You" for me), whether it waits on me, and the
 * person a reply goes back to.
 */
export function messageList(messages, me, mates = []) {
  const name = (id) => (id === me ? 'You' : mates.find((m) => m.user_id === id)?.name ?? 'A housemate');
  return [...messages]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .map((m) => ({
      ...m,
      fromName: name(m.from_user),
      toName: name(m.to_user),
      mine: m.from_user === me,
      unread: m.to_user === me && !m.read_at,
      other: m.from_user === me ? m.to_user : m.from_user,
    }));
}

/* ---------------------------------------------------------------- galaxy -- */

/** A position key inside one person's system: a shared repo appears in each. */
export const sk = (sys, id) => `${sys}|${id}`;

/**
 * One solar system per household member: their sun, the planets they have
 * worked on (or own), and only their own sessions as moons. `people` is
 * [{ id, name }] in the order to show them (me first); anyone else who
 * reported follows as "A housemate". Returns [{ id, name, planets }].
 */
export function galaxy(nodes, edges = [], people = []) {
  const owners = [];
  const seen = new Set();
  const add = (id) => { if (id && !seen.has(id)) { seen.add(id); owners.push(id); } };
  for (const p of people) if (nodes.some((n) => n.owner_id === p.id)) add(p.id);
  for (const n of nodes) if (MOON.has(n.kind)) add(n.owner_id);
  for (const n of nodes) if (PLANET.has(n.kind)) add(n.owner_id);
  if (owners.length <= 1) {
    const id = owners[0] ?? 'all';
    return [{ id, name: people.find((p) => p.id === id)?.name ?? 'Hive', planets: system(nodes, edges) }];
  }
  const mine = (n, o) => (MOON.has(n.kind) || n.kind === 'subagent' ? n.owner_id === o : true);
  return owners.map((o) => ({
    id: o,
    name: people.find((p) => p.id === o)?.name ?? 'A housemate',
    planets: system(nodes.filter((n) => mine(n, o)), edges).filter((p) => p.moons.length || p.node.owner_id === o),
  })).filter((g) => g.planets.length);
}

/**
 * Lay the systems out in open space: each gets a square region at least the
 * size of the screen's short side, with more than a region of empty space
 * between neighbors, so every person's system stands apart. The grid is the one that
 * fits the screen best once zoomed out. Keys are sk(system, node id), with
 * sk(system, 'sun') for its sun; `focus` is a planet key.
 * Returns { pos, cells: [{ id, x, y, s }], world: { w, h }, fit: { x, y, k } },
 * where `fit` is the view that shows every system at once.
 */
export function placeSystems(systems, w, h, t = 0, { focus = null } = {}) {
  const n = Math.max(1, systems.length);
  // Every system gets the same square: the screen's short side, or more when
  // a system needs more room for its planets' lanes.
  const S = Math.max(Math.min(w, h), ...systems.map((g) => systemSpan(g.planets)));
  const G = n > 1 ? S * 1.25 : 0;
  let best = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const ww = cols * S + (cols - 1) * G; const wh = rows * S + (rows - 1) * G;
    const k = Math.min(w / ww, h / wh);
    if (!best || k > best.k + 1e-9) best = { cols, rows, ww, wh, k };
  }
  const { cols, ww, wh, k } = best;
  const pos = new Map();
  const cells = systems.map((g, i) => {
    const x = (i % cols) * (S + G); const y = Math.floor(i / cols) * (S + G);
    const f = focus && focus.startsWith(`${g.id}|`) ? focus.slice(g.id.length + 1) : null;
    for (const [id, p] of layout(g.planets, S, t, { focus: f })) pos.set(sk(g.id, id), { ...p, x: p.x + x, y: p.y + y });
    return { id: g.id, x, y, s: S };
  });
  return { pos, cells, world: { w: ww, h: wh }, fit: { k, x: (w - ww * k) / 2, y: (h - wh * k) / 2 } };
}

/** Which system each session or subagent lives in: id → system id. */
export function homes(systems) {
  const out = new Map();
  for (const g of systems) for (const p of g.planets) for (const m of p.moons) {
    out.set(m.node.id, g.id);
    for (const s of m.subs) out.set(s.id, g.id);
  }
  return out;
}

/** A firing's two ends as position keys: from the session, to its target or its planet in the same system. */
export function firingEnds(f, home, pos) {
  const sys = home.get(f.from);
  if (!sys) return null;
  const from = sk(sys, f.from);
  if (!pos.has(from)) return null;
  let to = sk(sys, f.to);
  if (!pos.has(to)) {
    const there = home.get(f.to);
    to = there && pos.has(sk(there, f.to)) ? sk(there, f.to) : sk(sys, 'sun');
  }
  return { from, to };
}

/** What a planet looks like, chosen by its name so it never changes. */
export const LOOKS = ['terra', 'gas', 'ice', 'desert', 'rock', 'violet', 'gas', 'ocean'];
export function lookOf(key) {
  let h = 2166136261;
  for (const c of String(key)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return LOOKS[(h >>> 0) % LOOKS.length];
}

/**
 * Stars for an endless sky: the field repeats every w × h, so wherever the
 * view goes there are stars. `dx, dy` is how far it has drifted. Returns the
 * stars at their places on screen.
 */
export function starsAt(list, w, h, dx, dy) {
  const wrap = (v, m) => ((v % m) + m) % m;
  return list.map((s) => ({ ...s, x: wrap(s.x + dx, w), y: wrap(s.y + dy, h) }));
}

/** A steady field of stars for a w × h sky: [{ x, y, r, o, tint }]. */
export function stars(w, h, n = 180, seed = 7) {
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return Array.from({ length: n }, () => {
    const r = rnd();
    return { x: rnd() * w, y: rnd() * h, r: r < 0.85 ? 0.35 + rnd() * 0.5 : 0.9 + rnd() * 0.7, o: 0.25 + rnd() * 0.65, tint: rnd() < 0.12 ? 'warm' : rnd() < 0.2 ? 'blue' : 'white' };
  });
}

/* Each household member's star, in order: a yellow sun, a blue-white one, an orange one… */
export const SUNS = [
  { core: '#fffdf2', mid: '#ffe08a', edge: '#ff9f2e', glow: '255, 196, 92' },
  { core: '#ffffff', mid: '#cfe2ff', edge: '#6f9dff', glow: '140, 180, 255' },
  { core: '#fff6ee', mid: '#ffc59a', edge: '#ff6a3d', glow: '255, 130, 80' },
  { core: '#fbfff6', mid: '#d9ffc9', edge: '#5fcf8a', glow: '120, 220, 160' },
];


/* ---------------------------------------------------------- connections -- */

/**
 * Constellations: which planets in one system share work. A session, chat,
 * thread or subagent that worked on two planets (its home planet and any
 * other it touched, by its works_on links) joins them; a repo that is part
 * of a project joins those too. Returns [{ sys, a, b, w, via }] with `a`/`b`
 * planet ids, `w` how many pieces of work join them and `via` up to three
 * of their titles. Strongest first.
 */
export function constellations(systems, nodes, edges) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const touches = new Map(); // work id -> Set of node ids it works on / is part of
  const add = (from, to) => { if (!touches.has(from)) touches.set(from, new Set()); touches.get(from).add(to); };
  for (const e of edges) if (e.rel === 'works_on' || e.rel === 'part_of') add(e.src, e.dst);
  const out = new Map();
  for (const g of systems) {
    const planetIds = new Set(g.planets.map((p) => p.node.id));
    const shipsIn = new Map(); // an app folded into its repo counts as that repo
    for (const p of g.planets) for (const a of p.apps ?? []) shipsIn.set(a.id, p.node.id);
    const asPlanet = (id) => (planetIds.has(id) ? id : shipsIn.get(id) ?? null);
    const link = (x, y, title) => {
      if (!x || !y || x === y) return;
      const [a, b] = x < y ? [x, y] : [y, x];
      const k = `${g.id}|${a}|${b}`;
      const l = out.get(k) ?? { sys: g.id, a, b, w: 0, via: [] };
      l.w++;
      if (title && l.via.length < 3 && !l.via.includes(title)) l.via.push(title);
      out.set(k, l);
    };
    for (const p of g.planets) {
      for (const m of p.moons) {
        const works = [m.node, ...m.subs];
        const hit = new Set();
        for (const w of works) for (const t of touches.get(w.id) ?? []) { const pl = asPlanet(t); if (pl && pl !== p.node.id) hit.add(pl); }
        for (const pl of hit) link(p.node.id, pl, m.node.title);
      }
      for (const t of touches.get(p.node.id) ?? []) if (byId.get(t) && PLANET.has(byId.get(t).kind)) link(p.node.id, asPlanet(t), null);
    }
  }
  return [...out.values()].sort((x, y) => y.w - x.w);
}

const HOUR = 3_600_000;

/**
 * Mission telemetry: what's running, what waits, how busy the last hour
 * and day were. `trace` is 24 hourly event counts, oldest first.
 */
export function telemetry(nodes, events, now = Date.now()) {
  const trace = new Array(24).fill(0);
  let hour = 0; let tokens = 0;
  const start = now - 24 * HOUR;
  const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  for (const e of events) {
    const t = Date.parse(e.at);
    if (!(t <= now)) continue;
    if (t >= start) trace[Math.min(23, Math.floor((t - start) / HOUR))]++;
    if (t >= now - HOUR) hour++;
    if (t >= dayStart.getTime()) tokens += Number(e.tokens) || 0;
  }
  const working = nodes.filter((n) => (MOON.has(n.kind) || n.kind === 'subagent') && n.status === 'working').length;
  const last = events.reduce((m, e) => (e.at > m ? e.at : m), '');
  return { working, hour, day: trace.reduce((a, b) => a + b, 0), tokens, trace, last: last || null };
}

/** Recent events with the work they came from, newest first: the transmission log. */
export function transmissions(events, nodes, limit = 40) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return [...events]
    .filter((e) => byId.has(e.node_id))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, limit)
    .map((e) => ({ ...e, node: byId.get(e.node_id) }));
}

/**
 * A replay of the last `spanMs` at `speed`x: the virtual time a real
 * elapsed time maps to, and the firings lit at that moment (each lit for
 * `litMs` of real time). Pure, so the view can drive it from its clock.
 */
export function replayAt(events, nodes, { from, elapsedMs, speed, litMs = 2500 }) {
  const vnow = from + elapsedMs * speed;
  const lit = firings(events, nodes, vnow, litMs * speed).map((f) => ({ ...f, age: f.age / speed }));
  return { vnow, lit };
}
