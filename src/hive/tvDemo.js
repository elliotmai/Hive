import { useEffect, useState } from 'react';

/**
 * Hive TV's sample brain, for /tv?demo (previews and screenshots, like the
 * board's ?demo): a few repos and sessions, with a new event every few
 * seconds so the planets fire and the lanes light up. Nothing real.
 */
const REPOS = ['ticket-booth', 'Fridge-Board', 'GalaxyFarm', 'mykitchenhub', 'house-sensors', 'muster'];
const SESSIONS = [
  ['Move Ticket Booth to Supabase', 0, 'working', 'claude', 'Merge both PRs once checks pass'],
  ['Build a TV dashboard for Hive', 1, 'waiting', 'you', 'Pick a TV look'],
  ['Edit owner herds', 2, 'working', 'claude', 'Herd notes table and tag search'],
  ['Plan my week', 3, 'waiting', 'you', 'Approve 5 dinners'],
  ['Fix sensor offline alerts', 4, 'working', 'claude', 'Freeze alert thresholds'],
  ['Track how people use the apps', 1, 'done', 'nothing', '3 ideas posted at 7:41 AM'],
];
const SAID = ['Opened a pull request', 'Tests pass', 'Edited 3 files', 'Checks are green', 'Wrote the migration', 'Posted an update'];

function seed(now) {
  const iso = (min) => new Date(now - min * 60_000).toISOString();
  const nodes = REPOS.map((r, i) => ({ id: `r${i}`, key: `repo:elliotmai/${r}`, kind: 'repo', title: `elliotmai/${r}`, status: 'working', last_seen_at: iso(i * 7) }));
  const events = [];
  SESSIONS.forEach(([title, repo, status, owner, line], i) => {
    nodes.push({ id: `s${i}`, key: `session:${i}`, kind: 'session', title, parent_id: `r${repo}`, status, last_seen_at: iso(1 + i * 6) });
    for (let k = 0; k < 6; k++) events.push({ id: `e${i}-${k}`, node_id: `s${i}`, at: iso(2 + i * 6 + k * 9), type: k % 2 ? 'update' : 'reply', summary: SAID[(i + k) % SAID.length] });
    for (let k = 0; k < 3; k++) events.push({ id: `p${i}-${k}`, node_id: `s${i}`, at: iso(5 + i * 6 + k * 14), type: 'prompt' });
    if (i % 2 === 0) events.push({ id: `a${i}`, node_id: `s${i}`, at: iso(8 + i * 6), type: 'subagent_start', summary: 'Explore' });
    events.push({ id: `w${i}`, node_id: `s${i}`, at: iso(1 + i * 6), type: 'reply', summary: SAID[i % SAID.length], next_owner: owner, next_line: line });
  });
  nodes.push({ id: 'a0', key: 'subagent:0', kind: 'subagent', title: 'Explore', parent_id: 's0', status: 'working', last_seen_at: iso(2) });
  // Two breed crawls, so the crawl panel shows in the sample.
  const crawl = (code, breed, state, done, total, perMin, why = null) => nodes.push({ id: `c-${code}`, key: `crawl:${code}`, kind: 'session', title: `Crawl ${breed}`, status: state === 'running' ? 'working' : 'waiting', last_seen_at: iso(1),
    attrs: { source: 'cattle-graph', breed, code, state, done, total, pct: Math.round((done / total) * 100), per_min: perMin, blocked_reason: why, updated_at: iso(1) } });
  crawl('SIMM', 'Simmental', 'running', 41200, 96000, 38);
  crawl('MAINE', 'Maine-Anjou', 'running', 8800, 31000, 22);
  const knowledge = [1, 2, 3, 4].map((k) => ({ id: `k${k}`, created_at: iso(k * 20) }));
  return { nodes, events, knowledge, edges: [] };
}

export function useDemoBrain(on) {
  const [data, setData] = useState(() => (on ? seed(Date.now()) : null));
  const [fresh, setFresh] = useState([]);
  useEffect(() => {
    if (!on) return undefined;
    let n = 0;
    const id = setInterval(() => {
      const i = Math.floor(Math.random() * 5);
      const k = n++ % 6; // a mix: reports, a subagent, something learned, work aimed at another project
      const e = {
        id: `live${n}`, node_id: k === 2 ? 'a0' : `s${i}`, at: new Date().toISOString(), seenAt: Date.now(),
        type: k === 2 ? 'subagent_stop' : k === 4 ? 'learned' : 'update', summary: SAID[n % SAID.length],
        ...(k === 5 ? { to_node_id: `r${(i + 2) % REPOS.length}` } : {}),
      };
      setData((d) => ({ ...d, events: [e, ...d.events], nodes: d.nodes.map((x) => (x.id === e.node_id ? { ...x, last_seen_at: e.at } : x)) }));
      setFresh((f) => [...f, e].slice(-40));
    }, 1800);
    return () => clearInterval(id);
  }, [on]);
  return { data, fresh, live: on };
}

export const SAMPLE_WORKSHOP = [
  { id: 'w1', key: 'tv-night', title: 'Dim the TV at night', pitch: '', status: 'prototyping', updated_at: '2026-12-03T22:00:00Z' },
  { id: 'w2', key: 'meal-streaks', title: 'Dinner streak and variety score', pitch: '', status: 'brainstorming', updated_at: '2026-12-03T21:00:00Z' },
  { id: 'w3', key: 'farm-weather', title: 'Chore plan from tomorrow’s weather', pitch: '', status: 'brainstorming', updated_at: '2026-12-03T20:00:00Z' },
  { id: 'w4', key: 'lights-out', title: 'Whole-house lights out button', pitch: '', status: 'brainstorming', updated_at: '2026-12-03T19:00:00Z' },
  { id: 'w5', key: 'old-one', title: 'Recipe photo import', pitch: '', status: 'shipped', updated_at: '2026-12-02T19:00:00Z' },
];
export const SAMPLE_TICKETS = { open: 3, items: [{ id: 't1', title: 'Sticky bars', app: 'LearnLeaf', type: 'bug', agent: true }] };
