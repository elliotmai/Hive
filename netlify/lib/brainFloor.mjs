/*
 * The connector's `project_floor` tool: who is working on which app right now,
 * for a claude.ai page that draws it (Eli's factory view of his project).
 *
 * Everything comes from what sessions already report: brain.nodes (sessions,
 * chats, subagents, crawlers), brain.events (what happened) and brain.stream
 * (each step, owner only). The connector runs as the service role, so every
 * read is pinned to the key's own person. Steps are put in plain words here:
 * a command, a query or a prompt never leaves in its own text.
 */
import { brainRpc } from './brain.mjs';
import { needsFrom, readMine, rows } from './brainNeeds.mjs';
import { label, linkFor, readableTitles, workKey } from '../../src/hive/brainModel.js';
import { projectOf } from '../../src/hive/tvModel.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
/* Work heard from this lately is on the floor; a "working" one gone quiet for longer than BUSY is resting. */
export const FLOOR_MS = 36 * HOUR;
export const BUSY_MS = 12 * MIN;
const HELPER_MS = 6 * HOUR;
/* A chat's report and the step in its session that sent it land within seconds of each other. */
const TWIN_MS = 8_000;
const REPORT = 'mcp__Hive_Brain__report';
const CHECKLIST = 'mcp__hearthbot__update_progress_checklist';

const clip = (t, n) => {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
};
const ms = (t) => Date.parse(t || 0) || 0;

const TOOL_WORDS = [
  [/^(Bash|PowerShell)$/, 'Running a command'],
  [/^(Read|Grep|Glob|NotebookRead)$/, 'Reading files'],
  [/^(Edit|Write|MultiEdit|NotebookEdit)$/, 'Changing files'],
  [/^(WebSearch|WebFetch)$/, 'Looking something up'],
  [/^Skill$/, 'Reading a skill'],
  [/^(Agent|Task)$/, 'Sending out a helper'],
  [/^SubagentHandback$/, 'Handing work back'],
  [/hearthbot__request_decision$/, 'Asking you to decide'],
  [/hearthbot__(post_message|edit_message|post_widget)$/, 'Writing to you'],
  [/hearthbot__(message_|read_thread)/, 'Talking with another thread'],
  [/hearthbot__(start|stop)_remote_control$/, 'Using your computer'],
  [/^mcp__remote-devices__|^mcp__claude-in-chrome__/, 'Using your computer'],
  [/^mcp__memory__/, 'Checking its notes'],
  [/^mcp__Hive_Brain__board_/, 'Updating the task board'],
  [/^mcp__Hive_Brain__/, 'Talking to Hive'],
  [/^mcp__(Supabase|Neon)__/, 'Working on the database'],
  [/^mcp__(Netlify|Vercel)__/, 'Checking a deploy'],
  [/^mcp__claude-artifacts__publish/, 'Publishing a page'],
  [/^mcp__claude-artifacts__/, 'Working on a page'],
  [/subscribe_pr_activity$/, 'Watching a pull request'],
  [/^mcp__(Gmail|Google)/, 'Working in Google'],
];

/** One stream row in plain words, never its own text. */
export function stepWords(row) {
  if (row.kind === 'prompt') return 'Reading a new message';
  if (row.kind === 'thought') return 'Thinking it through';
  if (row.kind === 'text') return 'Writing it up';
  return TOOL_WORDS.find(([re]) => re.test(row.tool ?? ''))?.[1] ?? 'Using a tool';
}

/** The checklist line a thread is on, from "Checklist: ✱ Build the thing". */
export function checklistLine(body) {
  const m = /^Checklist:\s*(?:[✱✓○]\s*)?(.+)$/su.exec(String(body ?? '').trim());
  return m ? clip(m[1], 140) : null;
}

/**
 * Pairs a connector chat with the session that reported it. The two share no
 * id (a session knows its session link, its chat knows the thread's), so they
 * are matched by time: the report step and the event it made. Only a match
 * that is the single candidate on both sides counts.
 */
export function pairChats(nodes, events, reports) {
  const chats = new Set(nodes.filter((n) => n.kind === 'chat').map((n) => n.id));
  const votes = new Map();
  for (const e of events) {
    if (!chats.has(e.node_id)) continue;
    const near = new Set(reports.filter((r) => Math.abs(ms(r.at) - ms(e.at)) <= TWIN_MS).map((r) => r.node_id));
    if (near.size !== 1) continue;
    const [s] = near;
    const v = votes.get(e.node_id) ?? new Map();
    v.set(s, (v.get(s) ?? 0) + 1);
    votes.set(e.node_id, v);
  }
  const out = new Map();
  for (const [chat, v] of votes) {
    const [top, second] = [...v].sort((a, b) => b[1] - a[1]);
    if (!second || top[1] > second[1]) out.set(chat, top[0]);
  }
  return out;
}

const isCrawl = (n) => String(n.key).startsWith('crawl:');

/** The floor, from the person's own rows. */
export function floorFrom({ nodes, events, stream = [], reports = [], lists = [], me, now = Date.now() }) {
  const named = readableTitles(nodes, events);
  const byId = new Map(named.map((n) => [n.id, n]));
  const planetOf = projectOf(named);
  const { open, held } = needsFrom(nodes, events, me, now);
  const pair = pairChats(named, events, reports);

  // A thread's session and its chat are one worker.
  const mine = named.filter((n) => ['session', 'chat', 'thread'].includes(n.kind) && n.owner_id === me && !isCrawl(n));
  const keyOf = (n) => { const s = pair.get(n.id) && byId.get(pair.get(n.id)); return workKey(s ?? n); };
  const groups = new Map();
  for (const n of mine) {
    const k = keyOf(n);
    groups.set(k, [...(groups.get(k) ?? []), n]);
  }
  const asking = new Map(open.map((a) => [a.id, a]));
  const onHold = new Set(held.map((a) => a.id));
  const steps = new Map();
  for (const r of [...stream].sort((a, b) => b.id - a.id)) steps.set(r.node_id, [...(steps.get(r.node_id) ?? []), r]);
  const listOf = new Map();
  for (const r of [...lists].sort((a, b) => a.id - b.id)) listOf.set(r.node_id, r);

  const workers = [];
  const workerOf = new Map();
  for (const members of groups.values()) {
    const ask = members.map((n) => asking.get(n.id)).find(Boolean) ?? null;
    const at = members.reduce((a, n) => (String(n.last_seen_at) > a ? String(n.last_seen_at) : a), '');
    const rowsOf = members.flatMap((n) => steps.get(n.id) ?? []).sort((a, b) => b.id - a.id);
    const heard = Math.max(ms(at), ms(rowsOf[0]?.at));
    if (now - heard > FLOOR_MS && !ask) continue;
    if (!ask && members.every((n) => onHold.has(n.id))) continue;
    const chat = members.find((n) => n.kind === 'chat');
    const session = members.find((n) => n.kind === 'session');
    const thread = members.map((n) => n.attrs?.url).find((u) => /\/code\/project\//.test(u ?? ''));
    // The repo or app a member is in says more than the project that holds them all.
    const planets = [session, chat, ...members].filter(Boolean).map((n) => planetOf.get(n.id)).filter(Boolean);
    const planet = planets.find((p) => p.kind !== 'project') ?? planets[0] ?? null;
    const running = members.some((n) => n.status === 'working') && now - heard < BUSY_MS;
    const said = [];
    for (const r of rowsOf) {
      const w = stepWords(r);
      if (said.at(-1)?.text !== w) said.push({ at: r.at, text: w });
      if (said.length >= 6) break;
    }
    const line = members.map((n) => listOf.get(n.id)).filter(Boolean).sort((a, b) => b.id - a.id)[0];
    const last = events.filter((e) => !e.private && e.summary && ['reply', 'decision', 'end'].includes(e.type) && members.some((n) => n.id === e.node_id))
      .sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
    const w = {
      id: (session ?? chat ?? members[0]).id,
      title: clip((chat ?? session ?? members[0]).title, 90),
      app: planet ? label(planet) : null,
      kind: session ? 'thread' : 'chat',
      state: running ? 'working' : ask ? 'waiting' : members.every((n) => n.status === 'done') ? 'done' : 'resting',
      at: new Date(heard).toISOString(),
      doing: line ? checklistLine(line.body) : null,
      steps: said,
      said: last ? clip(last.summary, 260) : null,
      ask: ask?.line ?? null,
      link: thread ?? linkFor(session ?? chat ?? members[0], named),
    };
    workers.push(w);
    for (const n of members) workerOf.set(n.id, w.id);
  }
  workers.sort((a, b) => Number(b.state === 'working') - Number(a.state === 'working') || b.at.localeCompare(a.at));

  const helpers = named.filter((n) => n.kind === 'subagent' && workerOf.has(n.parent_id) && now - ms(n.last_seen_at) < HELPER_MS)
    .map((n) => ({ id: n.id, of: workerOf.get(n.parent_id), title: clip(n.attrs?.agent || 'Helper', 40), state: n.status === 'working' && now - ms(n.last_seen_at) < HOUR ? 'working' : 'done', at: n.last_seen_at }))
    .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 40);

  const machines = named.filter((n) => isCrawl(n) && n.owner_id === me).map((n) => ({
    id: n.id, title: clip(n.attrs?.breed || n.title, 40), app: planetOf.get(n.id) ? label(planetOf.get(n.id)) : null,
    state: String(n.attrs?.state || n.status || ''), pct: Number(n.attrs?.pct) || 0, per_min: Number(n.attrs?.per_min) || 0,
    done: Number(n.attrs?.done) || 0, total: Number(n.attrs?.total) || 0,
  })).sort((a, b) => b.per_min - a.per_min || a.title.localeCompare(b.title));

  const feed = events.filter((e) => !e.private && e.summary && ['reply', 'decision'].includes(e.type) && workerOf.has(e.node_id))
    .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 25)
    .map((e) => ({ id: e.id, at: e.at, by: workerOf.get(e.node_id), type: e.type, text: clip(e.payload?.headline || e.summary, 110) }));

  return { as_of: new Date(now).toISOString(), workers, helpers, machines, open, held, feed };
}

/** Read the key's person's rows and lay out their floor. */
export async function loadFloor(call, h, now = Date.now()) {
  const who = await brainRpc(call, 'key_user', { key_hash: h });
  if (who.status !== 200 || typeof who.body !== 'string') return { status: who.status === 401 ? 401 : 502 };
  const me = who.body;
  if (!/^[0-9a-f-]{36}$/i.test(me)) return { status: 502 };
  const since = new Date(now - FLOOR_MS).toISOString();
  const lately = new Date(now - 2 * HOUR).toISOString();
  const S = 'select=id,node_id,at,kind,tool';
  const [{ nodes, events }, stream, reports, lists] = await Promise.all([
    readMine(call, me, now, ',payload'),
    // Steps are read without their text: only the kind of step is ever shown.
    rows(call, 'stream', `${S}&owner_id=eq.${me}&at=gte.${lately}&order=id.desc`, 2),
    rows(call, 'stream', `${S}&owner_id=eq.${me}&tool=eq.${REPORT}&at=gte.${since}&order=id.desc`, 1),
    rows(call, 'stream', `${S},body&owner_id=eq.${me}&tool=eq.${CHECKLIST}&at=gte.${since}&order=id.desc`, 1),
  ]);
  return { status: 200, floor: floorFrom({ nodes, events, stream, reports, lists, me, now }) };
}
