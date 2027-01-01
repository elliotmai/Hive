/**
 * Hive TV: what the living-room screen shows, worked out from the rows the
 * signed-in screen (or person) may read. Pure, so it can be tested
 * (tvModel.test.js); TV.jsx draws it.
 *
 *   lanes    the running sessions, one lane each, with a pulse of activity
 *   tally    how many sessions wait on you, on Claude, or are done
 *   feed     the brain's latest events, one line each
 *   planets  the solar system: busiest repos and projects, their live moons
 *   ticker   the notices along the bottom
 */
import { headline } from './brainHeadline.js';
import { MOON, STALE_MS, heldAsks, label, needsYou, readableTitles, system, whoseMove, workKey } from './brainModel.js';

/** The Workshop app's node key: its chats are Wren's own thinking, never counted as work. */
export const WORKSHOP_APP = 'app:workshop';

const MIN = 60_000;
const HOUR = 60 * MIN;

/** Planet colors (no golds). */
export const PLANET_COLORS = ['#5ee0c0', '#ff9f6b', '#6bc4ff', '#f78fd8', '#b9b4d8', '#c48cff', '#7c8cff', '#8fe36b', '#ff7a7a'];
/** Whose move it is, in a painted world; SPACE_COLOR is the same in the original solar system. */
export const OWNER_COLOR = { you: '#ff8cc3', claude: '#ffa873', nothing: '#7deee4' };
export const SPACE_COLOR = { you: '#ff6b81', claude: '#7c8cff', nothing: '#5ee0c0' };

/**
 * Each project's lantern, fixed so it always looks the same: its symbol (a
 * glyphs.jsx name), size, the name people know it by, and that name's color
 * in the feed. `sun` is Hive itself, the big lantern in the middle. Keyed by repo or
 * project name in lowercase. A project not listed gets one worked out from
 * its name, which never changes either.
 */
export const PLANET_STYLES = {
  'fridge-board': { sun: true, glyph: 'home', size: 1.5, color: '#c48cff' },
  hive: { sun: true, glyph: 'home', size: 1.5, color: '#c48cff' }, // Fridge-Board is shown as Hive
  galaxyfarm: { name: 'GalaxyFarm', glyph: 'barn', size: 1.2, color: '#8fe36b' },
  mykitchenhub: { name: 'KitchenHub', glyph: 'pot', size: 1.0, color: '#ff9f6b' },
  muster: { name: 'Muster', glyph: 'pulse', size: 1.1, color: '#6bc4ff' },
  'ticket-booth': { name: 'Ticket Booth', glyph: 'ticket', size: 1.05, color: '#b7b2ff' },
  'house-sensors': { name: 'House Sensors', glyph: 'thermo', size: 1.0, color: '#5ee0c0' },
  'pool-heater-monitor': { name: 'House Sensors', glyph: 'thermo', size: 1.0, color: '#5ee0c0' },
  'learnleaf-organizer': { name: 'LearnLeaf', glyph: 'leaf', size: 0.95, color: '#7c8cff' },
  tripplan: { name: 'Wander', glyph: 'plane', size: 1.1, color: '#6bc4ff' },
  sidequest: { name: 'Side Quest', glyph: 'dice', size: 0.9, color: '#ff7a7a' },
  journaltogether: { name: 'Journal Together', glyph: 'book', size: 0.8, color: '#b9b4d8' },
  alcoholtracker: { name: 'Drink Tracker', glyph: 'glass', size: 0.8, color: '#ff7a7a' },
  'property-maintenance': { name: 'Property Care', glyph: 'wrench', size: 0.9, color: '#b9b4d8' },
  'znt-manager': { name: 'ZNT', glyph: 'cow', size: 0.85, color: '#5ee0c0' },
  'cattle-graph': { name: 'Cattle Graph', glyph: 'graph', size: 0.75, color: '#8fe36b' },
  'aerologger.github.io': { name: 'AeroLogger', glyph: 'binoculars', size: 0.95, color: '#7c8cff' },
  ourden: { name: 'Our Den', glyph: 'moon', size: 0.9, color: '#c48cff' },
  'live-canvas': { name: 'Live Canvas', glyph: 'cursor', size: 0.9, color: '#5ee0c0' },
  wren: { name: 'Wren', glyph: 'bird', size: 0.9, color: '#ff9f6b' },
  flightwall: { name: 'FlightWall', glyph: 'plane', size: 0.9, color: '#6bc4ff' },
  'hive-brain': { name: 'Brain', glyph: 'orbit', size: 0.9, color: '#f78fd8' },
  'hive-calendar': { name: 'Calendar', glyph: 'calendar', size: 0.9, color: '#b9b4d8' },
  'hive-tasks': { name: 'Tasks', glyph: 'tasklist', size: 0.9, color: '#c48cff' },
  'hive-notes': { name: 'Notes', glyph: 'note', size: 0.9, color: '#8fe36b' },
  'hive-folks': { name: 'Folks', glyph: 'people', size: 0.9, color: '#ff7a7a' },
  'hive-land': { name: 'Land', glyph: 'map', size: 0.9, color: '#5ee0c0' },
  'hive-jobs': { name: 'Job Search', glyph: 'briefcase', size: 0.9, color: '#ff9f6b' },
  'hive-finances': { name: 'Finances', glyph: 'wallet', size: 0.9, color: '#6bc4ff' },
  'hive-insights': { name: 'Insights', glyph: 'chart', size: 0.9, color: '#f78fd8' },
  'hive-workshop': { name: 'Workshop', glyph: 'flask', size: 0.9, color: '#b9b4d8' },
  'hive-auctions': { name: 'Auction Watch', glyph: 'gavel', size: 0.9, color: '#c48cff' },
  'hive-flights': { name: 'Flight Watch', glyph: 'plane', size: 0.9, color: '#8fe36b' },
  stimultrack: { name: 'StimulTrack', glyph: 'cup', size: 0.9, color: '#ff7a7a' },
  marquee: { name: 'Marquee', glyph: 'star', size: 0.9, color: '#5ee0c0' },
  'app-template': { glyph: 'box', size: 0.7, color: '#b9b4d8' },
};
/** The same projects as planets, for the original solar system (tvSolarSpace.js): the surface it paints, and rings. */
const LOOKS = ['terra', 'gas', 'ice', 'desert', 'rock', 'violet', 'gas', 'ocean'];
const SPACE_LOOKS = {
  'fridge-board': 'gas', hive: 'gas', galaxyfarm: 'terra', mykitchenhub: 'desert',
  muster: 'ice', 'ticket-booth': 'violet', 'house-sensors': 'ocean', 'pool-heater-monitor': 'ocean',
  'learnleaf-organizer': 'terra', tripplan: 'ocean', sidequest: 'desert', journaltogether: 'rock',
  alcoholtracker: 'desert', 'property-maintenance': 'rock', 'znt-manager': 'terra', 'cattle-graph': 'rock',
  'aerologger.github.io': 'ice', ourden: 'violet', 'app-template': 'rock',
};
const RINGED = new Set(['fridge-board', 'hive', 'muster', 'ourden']);
const hash = (str) => { let h = 2166136261; for (const c of String(str)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

/** A planet's fixed style from its node key (repo:owner/Name, project:…). */
export function planetStyle(key) {
  const name = String(key ?? '').replace(/^[a-z]+:/, '').split('/').pop().toLowerCase();
  const h = hash(name);
  const look = SPACE_LOOKS[name] || LOOKS[h % LOOKS.length];
  const rings = SPACE_LOOKS[name] ? RINGED.has(name) : ['gas', 'ice', 'violet'].includes(look) && ((h >>> 4) & 1) === 1;
  if (PLANET_STYLES[name]) return { look, rings, ...PLANET_STYLES[name] };
  return { look, rings, glyph: 'box', size: 0.8 + ((h >>> 8) % 5) * 0.1, color: PLANET_COLORS[(h >>> 12) % PLANET_COLORS.length] };
}

/** What the TV calls a planet: the app's own name, not its repo's. */
const nameOf = (n) => (n && planetStyle(n.key).name) || label(n);

/** The latest event of any kind per node (private ones left out). */
function lastEvents(events) {
  const any = new Map();
  for (const e of events) {
    if (e.private) continue;
    const a = any.get(e.node_id);
    if (!a || e.at > a.at) any.set(e.node_id, e);
  }
  return any;
}

/* A session that has stopped: its container ended or it reported it was done. */
const STOPPED_STATUS = new Set(['done', 'failed']);
const STOPPED_EVENT = new Set(['end', 'done']);
const stopped = (n, last) => STOPPED_STATUS.has(n.status) || STOPPED_EVENT.has(last?.type);

/** Whose move each session is (brainModel's whoseMove, the rule Needs you uses), private events left out. */
const movesOf = (nodes, events) => whoseMove(nodes, events.filter((e) => !e.private));

const DOING = {
  start: 'Starting', prompt: 'Reading your message', reply: 'Replied', note: 'Working', learned: 'Learned something',
  decision: 'Decided', update: 'Working', answered: 'Working', subagent_start: 'Subagents working', subagent_stop: 'Subagent finished',
  tool: 'Working', commit: 'Committed', done: 'Done', end: 'Ended',
};

/** What a lane says it is doing, in a word or two. */
export function statusText(owner, node, lastEvent) {
  if (owner === 'you') return 'Needs you';
  if (owner === 'nothing') return node.status === 'failed' ? 'Failed' : 'Done';
  if (node.status === 'working' && lastEvent?.type === 'reply') return 'Working';
  return DOING[lastEvent?.type] || 'Working';
}

/** Events per bucket over the last `span`, oldest first: the lane's pulse. */
export function pulse(events, nodeId, now, { buckets = 12, span = HOUR } = {}) {
  const out = new Array(buckets).fill(0);
  const start = now - span;
  for (const e of events) {
    if (e.node_id !== nodeId) continue;
    const t = Date.parse(e.at);
    if (!(t >= start && t <= now)) continue;
    out[Math.min(buckets - 1, Math.floor(((t - start) / span) * buckets))]++;
  }
  return out;
}

const clip = (t, n) => {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

/**
 * Sessions worth a lane: everything that needs you (as the tally counts it),
 * then what is still going or was heard from in the last `recentMs`.
 * Waiting on you first, newest first.
 */
/**
 * The project (planet) each piece of work belongs to, by id. A session with
 * no project of its own (a project thread's hook session, which starts above
 * every checkout) takes the project of its twin: the connector chat with the
 * same link, which names its repo or project. Work with neither has none.
 */
export function projectOf(named) {
  const out = new Map();
  for (const p of system(named)) if (p.node.id !== 'other') for (const m of p.moons) out.set(m.node.id, p.node);
  const byUrl = new Map();
  for (const n of named) {
    const url = n.attrs?.url;
    if (url && out.has(n.id) && !byUrl.has(url)) byUrl.set(url, out.get(n.id));
  }
  for (const n of named) {
    if (out.has(n.id) || !MOON.has(n.kind)) continue;
    const twin = n.attrs?.url && byUrl.get(n.attrs.url);
    if (twin) out.set(n.id, twin);
  }
  return out;
}

/* Who a line is from when its work has no project: never the session's own title or summary. */
const NO_PROJECT = 'Claude';

/** The later of two ISO times ('' when neither). */
const latest = (a, b) => { const x = String(a || ''), y = String(b || ''); return x > y ? x : y; };

export function lanes(nodes, events, now = Date.now(), { max = 6, recentMs = 6 * HOUR, me = null } = {}) {
  const named = readableTitles(nodes, events);
  const planetOf = projectOf(named);
  const any = lastEvents(events);
  const moves = movesOf(named, events);
  // Everything that needs you (the same list as the You count), however old;
  // the rest only while working or lately heard from.
  const needList = needsYou(named, events.filter((e) => !e.private), me, now);
  const needs = new Set(needList.map((x) => x.node.id));
  // The same ask reported from several places is one item: one lane, its own.
  const folded = new Set(needList.flatMap((x) => (x.nodes ?? []).slice(1).map((n) => n.id)));
  const oldAsk = new Map(needList.filter((x) => x.stale).map((x) => [x.node.id, Math.floor((now - Date.parse(x.at)) / (24 * HOUR))]));
  const askedAt = new Map(needList.map((x) => [x.node.id, x.at]));
  const rows = named
    .filter((n) => MOON.has(n.kind))
    .filter((n) => {
      if (folded.has(n.id)) return false;
      if (needs.has(n.id)) return true;
      if (isCrawl(n)) return false; // crawlers have their own panel
      if (moves.get(n.id)?.held) return false; // on hold: parked, counted apart, no lane
      if (moves.get(n.id)?.owner === 'you') return false; // someone else's ask: not counted, not shown
      const age = now - Date.parse(n.last_seen_at || 0);
      return (n.status === 'working' || n.status === 'waiting') ? age < 2 * 24 * HOUR : age < recentMs;
    })
    .map((n) => {
      const m = moves.get(n.id);
      const last = any.get(n.id);
      // Claude's move, but the session has stopped: nothing is running, so it
      // reads as finished (gray, Ended or Done), not as Claude working.
      const o = (m?.owner || 'claude') === 'claude' && stopped(n, last) ? 'nothing' : (m?.owner || 'claude');
      const planet = planetOf.get(n.id) || null;
      const step = m?.event?.next_line || (last && last.type !== 'prompt' ? last.summary : '') || '';
      return {
        id: n.id, title: clip(n.title, 70), owner: o, status: oldAsk.has(n.id) ? `Needs you · ${oldAsk.get(n.id)}d` : statusText(o, n, last), stale: oldAsk.has(n.id),
        planet: planet ? nameOf(planet) : null,
        color: OWNER_COLOR[o] || OWNER_COLOR.claude, // the same colors as the tally: you, claude, done
        step: clip(step, 90), at: n.last_seen_at, work: workKey(n),
        // How recent, for the order within a group: when it asked you, or its latest activity.
        when: o === 'you' ? String(askedAt.get(n.id) || m?.event?.at || n.last_seen_at || '') : latest(n.last_seen_at, last?.at),
      };
    });
  // A thread's session and its connector chat are one piece of work: one lane, the newest.
  const one = new Map();
  for (const r of rows) if (!one.has(r.work) || String(r.at) > String(one.get(r.work).at)) one.set(r.work, r);
  // Needs you, then Claude working, then done; newest first within each.
  const rank = { you: 0, claude: 1, nothing: 2 };
  const list = [...one.values()];
  list.sort((a, b) => (rank[a.owner] ?? 1) - (rank[b.owner] ?? 1) || b.when.localeCompare(a.when));
  // The little activity graph, only for the lanes that show (it reads every event).
  return list.slice(0, max).map((r) => ({ ...r, pulse: pulse(events, r.id, now) }));
}

/**
 * Whose move it is across the household's work, each piece counted once (a
 * thread's session and its chat are one): `you` is what Needs you lists
 * for `me` (the TV's owner; everyone's without),
 * `claude` what is still Claude's to do (heard from in the last 3 days),
 * `nothing` what finished today (since local midnight), and `held` the
 * asks put on hold (in none of the others).
 */
export function tally(nodes, events, now = Date.now(), me = null) {
  const moves = movesOf(nodes, events);
  const any = lastEvents(events);
  const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
  const claude = new Set(); const done = new Set();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    if (!MOON.has(n.kind)) continue;
    // Wren's own Workshop writes are not Eli's plate (they once made ~1,100 'claude' items).
    if (byId.get(n.parent_id)?.key === WORKSHOP_APP) continue;
    const m = moves.get(n.id);
    const seen = Math.max(Date.parse(n.last_seen_at || 0) || 0, Date.parse(m?.event?.at || 0) || 0);
    if (m?.owner === 'claude' && !stopped(n, any.get(n.id)) && now - seen < STALE_MS) claude.add(workKey(n));
    if (m?.owner === 'nothing' && !m.held && seen >= midnight.getTime()) done.add(workKey(n));
  }
  const open = events.filter((e) => !e.private);
  return { you: needsYou(nodes, open, me, now).length, claude: claude.size, nothing: done.size, held: heldAsks(nodes, open, me, now).length };
}

/**
 * The feed: newest events first, one line each, saying in a few words what
 * happened (brainHeadline). Events with nothing to say (a container
 * stopping, a turn that ended without words) are left out, and the same
 * line from the same work (twin reports, a reply heard twice) shows once. A
 * person's prompt is never shown in words (prompts are private, and the TV
 * is in a room), only that one arrived.
 */
export function feed(nodes, events, { max = 5 } = {}) {
  const named = readableTitles(nodes, events);
  const byId = new Map(named.map((n) => [n.id, n]));
  const planetOf = projectOf(named);
  const colorOf = (key) => planetStyle(key).color;
  const shown = events.filter((e) => !e.private);
  const out = [];
  const seen = new Set();
  for (const e of [...shown].sort((a, b) => String(b.at).localeCompare(String(a.at)))) {
    if (out.length >= max) break;
    const n = byId.get(e.node_id);
    if (!n) continue;
    const said = headline(e, { node: n, events: shown });
    if (!said) continue;
    // A subagent's line is from its session's project.
    const planet = planetOf.get(n.id) || (n.kind === 'subagent' ? planetOf.get(n.parent_id) : null) || null;
    const who = planet ? clip(nameOf(planet), 28) : NO_PROJECT;
    const asks = e.type !== 'prompt' && e.next_owner === 'you' && e.next_line ? ` · YOU: ${e.next_line}` : '';
    const text = clip(`${said}${asks}`, 110);
    const same = `${who}|${text}`;
    if (seen.has(same)) continue;
    seen.add(same);
    out.push({ id: e.id, at: e.at, who, you: e.next_owner === 'you', color: e.next_owner === 'you' ? OWNER_COLOR.you : planet ? colorOf(planet.key) : OWNER_COLOR.claude, text });
  }
  return out;
}

/**
 * The solar system: the busiest planets (repos, projects, apps) heard from
 * in the last week, each with its sessions from the last day as moons.
 */
const ACTIVE_MS = 3 * HOUR;

export function planets(nodes, events, now = Date.now(), { max = 40, moons = 4, edges = [] } = {}) {
  const named = readableTitles(nodes, events);
  const moves = movesOf(nodes, events);
  const toneOf = (m) => (m?.held ? 'off' : m?.owner === 'you' || m?.owner === 'nothing' ? m.owner : 'claude');
  // Every project shows; one with nothing going on is an unlit lantern.
  const busy = (p) => p.moons.filter((m) => (m.node.status === 'working' || m.node.status === 'waiting') && now - Date.parse(m.node.last_seen_at || 0) < ACTIVE_MS).length;
  return system(named, edges) // an app with no sessions of its own rides on the repo that ships it
    .filter((p) => p.node.id !== 'other')
    .slice(0, max)
    .map((p) => {
      const lamps = p.moons
        .filter((m) => now - Date.parse(m.node.last_seen_at || 0) < 24 * HOUR)
        .map((m) => ({ id: m.node.id, tone: toneOf(moves.get(m.node.id)) }));
      const active = busy(p);
      // A lantern is lit while something is going on in it, in the color that matters most.
      const tone = lamps.some((m) => m.tone === 'you') ? 'you' : active ? 'claude' : lamps.some((m) => m.tone === 'nothing') ? 'nothing' : null;
      return {
        id: p.node.id, key: p.node.key, name: nameOf(p.node), color: planetStyle(p.node.key).color, style: planetStyle(p.node.key),
        active, tone, dim: !tone, moons: lamps.slice(0, moons),
      };
    });
}

/** The planet an event lights up: its session's planet, or the planet itself. */
export function planetFor(event, nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let n = byId.get(event.node_id);
  for (let i = 0; n && i < 8; i++, n = byId.get(n.parent_id)) {
    if (['repo', 'project', 'app', 'household'].includes(n.kind)) return n.id;
  }
  return null;
}

const TO_BRAIN = new Set(['learned', 'decision', 'done']);

/**
 * The light an event sends across the solar system, as hops drawn one after
 * another: `[{ from, to, kind }]`, each end 'sun', a planet id or a moon id
 * from `shown` (planets()). The brain's rule (brainModel firings): an event
 * travels from its node to the node it fired at, else up to its parent.
 *  - a session (moon) reports to its project (planet), and the planet passes
 *    it on to the sun (the brain);
 *  - an event aimed at another session or project crosses between them;
 *  - a subagent's event pulses on its session's moon, then goes on up;
 *  - something learned or decided goes to the sun as kind 'brain'.
 */
export function fireFor(event, nodes, shown = []) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const planetIds = new Set(shown.map((p) => p.id));
  const moonOf = new Map(shown.flatMap((p) => p.moons.map((m) => [m.id, p.id])));
  const end = (id) => {
    let n = byId.get(id);
    for (let i = 0; n && i < 8; i++, n = byId.get(n.parent_id)) {
      if (moonOf.has(n.id) || planetIds.has(n.id)) return n.id;
    }
    return 'sun';
  };
  const src = byId.get(event.node_id);
  if (!src) return [];
  const kind = TO_BRAIN.has(event.type) ? 'brain' : 'report';
  const from = end(src.id);
  const hops = [];
  const up = (at) => { // from a moon to its planet, from a planet to the sun
    if (moonOf.has(at)) { hops.push({ from: at, to: moonOf.get(at), kind }); at = moonOf.get(at); }
    if (at !== 'sun') hops.push({ from: at, to: 'sun', kind });
  };
  if (src.kind === 'subagent' && from !== 'sun') hops.push({ from, to: from, kind: 'agent' });
  const aimed = event.to_node_id && byId.has(event.to_node_id) ? end(event.to_node_id) : null;
  if (aimed && aimed !== from && aimed !== 'sun' && moonOf.get(from) !== aimed) {
    hops.push({ from, to: aimed, kind: 'link' });
    if (kind === 'brain') up(aimed);
  } else if (from !== 'sun') up(from);
  return hops;
}

/** The session an event belongs to (a subagent's event counts for its session). */
export function laneFor(event, nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const n = byId.get(event.node_id);
  if (!n) return null;
  return n.kind === 'subagent' ? n.parent_id : n.id;
}

/* --------------------------------------------------------------- stats --- */

/**
 * Today's Claude and brain numbers for the sky's corner, counted from local
 * midnight: sessions that did anything, prompts and replies (counts only,
 * never words), and facts the brain learned.
 */
export function stats(nodes = [], events = [], knowledge = [], now = Date.now()) {
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  const since = d.getTime();
  const today = events.filter((e) => Date.parse(e.at) >= since);
  const kind = new Map(nodes.map((n) => [n.id, n.kind]));
  const count = (t) => today.filter((e) => e.type === t).length;
  return {
    sessions: new Set(today.filter((e) => ['session', 'thread', 'chat'].includes(kind.get(e.node_id))).map((e) => e.node_id)).size,
    prompts: count('prompt'),
    replies: count('reply'),
    facts: knowledge.filter((k) => Date.parse(k.created_at) >= since).length,
  };
}

/* -------------------------------------------------------------- ticker --- */

const dayName = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' });

/**
 * The notices along the bottom, most pressing first. Each is
 * `{ text, tone }` with tone 'alert' (coral) or 'info'.
 */
export function ticker({ weather, choresLeft = 0, idea = null, thinking = '', now = new Date() } = {}) {
  const out = [];
  const days = weather?.days || [];
  const freeze = days.slice(0, 3).find((d) => d.lo != null && d.lo <= 32);
  if (freeze) {
    const today = days[0]?.date === freeze.date;
    out.push({ text: `Freeze ${today ? 'tonight' : dayName(freeze.date)}, low ${freeze.lo}°`, tone: 'alert' });
  }
  const storm = days.slice(0, 2).find((d) => d.rain != null && d.rain >= 70);
  if (storm) out.push({ text: `${storm.rain}% chance of rain ${days[0]?.date === storm.date ? 'today' : dayName(storm.date)}`, tone: 'info' });
  if (choresLeft > 0) out.push({ text: `${choresLeft} farm chore${choresLeft === 1 ? '' : 's'} left today`, tone: 'info' });
  if (idea) out.push({ text: `Latest idea: ${clip(idea, 70)}`, tone: 'info' });
  if (thinking) out.push({ text: `Thinking about: ${clip(thinking, 90)}`, tone: 'info' });
  if (!out.length) out.push({ text: `All quiet. ${now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}`, tone: 'info' });
  return out;
}

/** A count that stays short on a tile: 999, 1.2K, 12.3K, 999.9K, 1.2M. */
export function compactCount(n) {
  const v = Math.max(0, Math.round(Number(n) || 0));
  if (v < 1000) return String(v);
  const k = Math.round(v / 100) / 10; // thousands, one decimal
  if (k < 1000) return `${k.toFixed(1)}K`;
  const m = Math.round(v / 1e5) / 10; // millions, one decimal
  return `${m.toFixed(1)}M`;
}

/** The TV clock: 10:19, no AM/PM (the room knows). */
export const tvClock = (d) => `${(d.getHours() % 12) || 12}:${String(d.getMinutes()).padStart(2, '0')}`;

/**
 * One key per ask in Needs you (for `me`): the piece of work and when it
 * asked, so the same work asking again counts as new.
 */
export function askKeys(nodes, events, now = Date.now(), me = null) {
  return needsYou(nodes, events.filter((e) => !e.private), me, now).map((x) => `${workKey(x.node)}|${x.at}`);
}

/**
 * Should the TV chime? Only for an ask that wasn't there before (never on
 * the first look, a refresh or a Done), not at night, and at most once every
 * `gap` ms. Returns the time it chimed, or null.
 */
export function chimeFor(prev, next, { now = Date.now(), last = 0, gap = 20_000, night = false } = {}) {
  if (!prev || night || now - last < gap) return null;
  const had = new Set(prev);
  return next.some((k) => !had.has(k)) ? now : null;
}

/* -------------------------------------------------------------- crawls --- */

/** A cattle-graph breed crawl (one node per breed, key 'crawl:<CODE>'). */
export const isCrawl = (n) => String(n?.key || '').startsWith('crawl:') && n?.attrs?.source === 'cattle-graph';

const CRAWL_STALE_MS = 10 * 60_000;

/**
 * The breed crawls to show, or [] when none is running (the panel only shows
 * while one is). Running first, then blocked, then the rest; a running crawl
 * whose heartbeat is over 10 minutes old reads as stalled.
 */
export function crawls(nodes = [], now = Date.now()) {
  const all = nodes.filter(isCrawl).map((n) => {
    const a = n.attrs || {};
    const beat = Date.parse(a.updated_at || n.last_seen_at || 0) || 0;
    const state = a.state === 'running' && now - beat > CRAWL_STALE_MS ? 'stale' : String(a.state || 'stopped');
    const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
    const total = num(a.total), done = num(a.done);
    const pct = num(a.pct) ?? (total && done != null ? Math.round((done / total) * 100) : null);
    return { id: n.id, breed: String(a.breed || n.title || a.code || '').replace(/^Crawl\s+/, ''), state, pct: pct == null ? null : Math.max(0, Math.min(100, pct)),
             done, total, perMin: num(a.per_min), blocked: a.blocked_reason ? String(a.blocked_reason).slice(0, 80) : null, beat };
  });
  if (!all.some((c) => c.state === 'running')) return [];
  const rank = { running: 0, blocked: 1, stale: 2 };
  return all.filter((c) => c.state in rank).sort((a, b) => rank[a.state] - rank[b.state] || b.beat - a.beat).slice(0, 5);
}

/** One crawl's summary line for the TV: "1,234 / 56,789 · 42/min", or why it isn't moving. */
export function crawlLine(c) {
  if (c.state === 'blocked') return `Blocked${c.blocked ? `: ${c.blocked}` : ''}`;
  if (c.state === 'stale') return 'Stalled';
  const n = (v) => Math.round(v).toLocaleString('en-US');
  return [
    c.done != null && (c.total != null ? `${n(c.done)} / ${n(c.total)}` : n(c.done)),
    c.perMin != null && `${n(c.perMin)}/min`,
  ].filter(Boolean).join(' · ') || (c.pct != null ? `${c.pct}%` : 'Starting');
}

/* --------------------------------------------------------------- limit --- */

/**
 * Is Claude out of usage? The newest 'limit' event (muster reports Claude
 * Code's StopFailure on a usage limit) still counts until the time it said
 * the limit lifts, or for an hour if it didn't say, unless a session has
 * replied since. Returns { resetsAt } (an ISO time or null), or null.
 */
export function claudeLimit(events = [], now = Date.now()) {
  let limit = null, after = null;
  for (const e of events) {
    if (e.private) continue;
    if (e.type === 'limit' && (!limit || e.at > limit.at)) limit = e;
  }
  if (!limit) return null;
  for (const e of events) if (e.type === 'reply' && e.at > limit.at) { after = e; break; }
  if (after) return null;
  const resetsAt = typeof limit.payload?.resets_at === 'string' ? limit.payload.resets_at : null;
  const until = resetsAt ? Date.parse(resetsAt) : Date.parse(limit.at) + 3_600_000;
  return until > now ? { resetsAt } : null;
}

/** Night: 10 PM to 6 AM, when the screen dims to red so it doesn't light the room. */
export const isNight = (d) => d.getHours() >= 22 || d.getHours() < 6;

/** A few pixels each minute, in a slow loop, so nothing burns in. */
export function drift(d) {
  const m = d.getHours() * 60 + d.getMinutes();
  const a = (m % 60) / 60 * Math.PI * 2;
  return { x: Math.round(Math.cos(a) * 6), y: Math.round(Math.sin(a) * 4) };
}
