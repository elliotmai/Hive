/*
 * The connector's `needs_you` tool: the person's Needs you list, worked out
 * exactly as the Brain app and the TV work it out (src/hive/brainModel.js),
 * so a claude.ai artifact (Eli's "Project status" page) can show it live.
 *
 * The connector runs as the service role, so every read here is pinned to the
 * key's own person: their nodes and their events, nothing of anyone else's.
 */
import { brainRpc } from './brain.mjs';
import { heldAsks, label, linkFor, needsYou, readableTitles } from '../../src/hive/brainModel.js';

const DAY = 86_400_000;
const NODE_COLS = 'id,key,kind,title,parent_id,owner_id,status,visibility,attrs,first_seen_at,last_seen_at';
const EVENT_COLS = 'id,node_id,at,type,summary,next_owner,next_line,private';
/* Same windows as the Brain app (brainData.loadBrain): asks reach back 60 days, other events 14. */
const ASK_DAYS = 60;
const RECENT_DAYS = 14;
const QUIET = 'learned,tool,subagent_start,subagent_stop,end';
const PAGE = 1000;

/** Rows from a brain table as the service role, read on until a page comes back short. */
export async function rows(call, table, query, max = 5) {
  const out = [];
  for (let i = 0; i < max; i++) {
    const res = await call(`/rest/v1/${table}?${query}&limit=${PAGE}&offset=${i * PAGE}`, { headers: { 'accept-profile': 'brain' } });
    if (!res.ok) throw new Error(`The brain refused the ${table} read`);
    const page = await res.json();
    out.push(...page);
    if (page.length < PAGE) break;
  }
  return out;
}

/** https links written into a line or a reply, so the page can link straight to where the person acts. */
export function linksIn(...texts) {
  const seen = new Set();
  for (const t of texts) {
    for (const m of String(t ?? '').matchAll(/https:\/\/[^\s<>"')\]]+/g)) seen.add(m[0].replace(/[.,;:!?]+$/, ''));
  }
  return [...seen].slice(0, 4);
}

const clip = (t, n) => {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

/** One ask as the page shows it. `said` is the work's newest public reply, for context. */
export function askOut(item, nodes, said) {
  const n = item.node;
  const reply = said.get(n.id) ?? item.nodes.map((x) => said.get(x.id)).find(Boolean) ?? null;
  return {
    id: n.id,
    title: n.title || 'Untitled work',
    line: item.line,
    at: item.at,
    stale: Boolean(item.stale),
    held_at: item.heldAt ?? null,
    where: item.planet ? label(item.planet) : null,
    kind: n.kind,
    link: linkFor(n, nodes),
    links: linksIn(item.line, reply?.summary),
    said: reply ? clip(reply.summary, 320) : null,
    places: item.nodes.length,
  };
}

/** The person's asks, from their own rows: { open, held }. `me` is their user id. */
export function needsFrom(nodes, events, me, now = Date.now()) {
  const readable = readableTitles(nodes, events);
  const said = new Map();
  for (const e of events) {
    if (e.private || !e.summary || e.type !== 'reply') continue;
    const had = said.get(e.node_id);
    if (!had || e.at > had.at) said.set(e.node_id, e);
  }
  return {
    open: needsYou(readable, events, me, now).map((it) => askOut(it, readable, said)),
    held: heldAsks(readable, events, me, now).map((it) => askOut(it, readable, said)),
  };
}

/** A person's nodes (with the planets they hang off) and events, as far back as their asks go. `more` adds event columns. */
export async function readMine(call, me, now = Date.now(), more = '') {
  const asks = new Date(now - ASK_DAYS * DAY).toISOString();
  const recent = new Date(now - RECENT_DAYS * DAY).toISOString();
  const [mine, events] = await Promise.all([
    rows(call, 'nodes', `select=${NODE_COLS}&owner_id=eq.${me}&order=last_seen_at.desc`, 3),
    rows(call, 'events', `select=${EVENT_COLS}${more}&owner_id=eq.${me}&at=gte.${asks}` +
      `&or=(next_owner.not.is.null,and(at.gte.${recent},type.not.in.(${QUIET})))&order=at.desc,id.desc`, 6),
  ]);
  // The planets (repos, projects, apps) their work hangs off, which may be the household's.
  const have = new Set(mine.map((n) => n.id));
  const missing = [...new Set(mine.map((n) => n.parent_id).filter((p) => p && !have.has(p)))];
  const parents = missing.length ? await rows(call, 'nodes', `select=${NODE_COLS}&id=in.(${missing.slice(0, 300).join(',')})`, 1) : [];
  return { nodes: [...mine, ...parents], events };
}

/** Read the key's person's rows and work out their Needs you list. */
export async function loadNeeds(call, h, now = Date.now()) {
  const who = await brainRpc(call, 'key_user', { key_hash: h });
  if (who.status !== 200 || typeof who.body !== 'string') return { status: who.status === 401 ? 401 : 502 };
  const me = who.body;
  if (!/^[0-9a-f-]{36}$/i.test(me)) return { status: 502 };
  const { nodes, events } = await readMine(call, me, now);
  return { status: 200, me, ...needsFrom(nodes, events, me, now) };
}
