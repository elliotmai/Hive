import { useEffect, useRef, useState } from 'react';
import { supabase } from './account';
import { callApi } from '@/data/api';
import { pages, eventPages } from './paging';

export { pages, eventPages };

/**
 * Hive Brain's rows, read as the signed-in person: row-level security means
 * each person sees their own work, their household's, and nothing private
 * to anyone else. New events and node changes arrive live.
 */

const must = ({ data, error }) => { if (error) throw error; return data; };
const NODE_COLS = 'id,key,kind,title,parent_id,owner_id,status,visibility,attrs,first_seen_at,last_seen_at';
// headline: the few words on what happened (payload.headline), without the rest of the payload.
const EVENT_COLS = 'id,node_id,to_node_id,at,type,summary,next_owner,next_line,tokens,cost_usd,private,headline:payload->>headline';
const KNOW_COLS = 'id,node_id,subject,title,body,source_url,status,superseded_by,verified_at,created_at,visibility';
const DAYS = 14;
/* Sent on window when an item is marked Done, so the home screen's badge counts again at once. */
export const BRAIN_CLEARED = 'hive-brain-cleared';
/* What's Next lines are read further back than other events: an ask stays until it's answered or done. */
const ASK_DAYS = 60;

export async function loadBrain() {
  const sb = await supabase();
  const b = sb.schema('brain');
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const asks = new Date(Date.now() - ASK_DAYS * 86_400_000).toISOString();
  const [nodes, recent, owned, knowledge, edges] = await Promise.all([
    pages(() => b.from('nodes').select(NODE_COLS).order('last_seen_at', { ascending: false }), 3),
    eventPages(() => b.from('events').select(EVENT_COLS).gte('at', since), 6),
    // Every What's Next of the last two months, however busy the last two weeks were:
    // without its YOU line an ask can't be matched to the Done that cleared it.
    eventPages(() => b.from('events').select(EVENT_COLS).not('next_owner', 'is', null).gte('at', asks), 3),
    pages(() => b.from('knowledge').select(KNOW_COLS).order('created_at', { ascending: false }), 2),
    pages(() => b.from('edges').select('src,dst,rel'), 5),
  ]);
  const seen = new Set(recent.map((e) => e.id));
  return { nodes, events: [...recent, ...owned.filter((e) => !seen.has(e.id))].sort(newest('at')), knowledge, edges };
}

/** Search what the brain knows (current facts first). */
export async function searchBrain(q) {
  const sb = await supabase();
  return must(await sb.schema('brain').rpc('search', { q, max_rows: 50 }));
}

/** Mark a fact as disputed: it stays, flagged, until someone corrects it. */
export async function disputeFact(id) {
  const sb = await supabase();
  must(await sb.schema('brain').rpc('dispute', { kid: id }));
}

/** Rows merged by id, newest version winning; `cmp` keeps the list in order. */
export function mergeRows(list, rows, cmp) {
  if (!rows?.length) return list;
  const byId = new Map(list.map((x) => [x.id, x]));
  for (const r of rows) byId.set(r.id, { ...byId.get(r.id), ...r });
  const out = [...byId.values()];
  return cmp ? out.sort(cmp) : out;
}
const newest = (field) => (a, b) => String(b[field]).localeCompare(String(a[field]));
const edgeKey = (e) => `${e.src}>${e.dst}>${e.rel}`;

/**
 * Nodes marked Done or put on hold since `since`: those change only attrs, so
 * last_seen_at doesn't show them. One request for both stamps (every one scans
 * and checks every node), or one each if the combined filter is refused.
 * `narrow(query)` adds filters, e.g. to one person's work.
 */
export async function stampedNodes(b, cols, since, narrow = (q) => q) {
  const base = () => narrow(b.from('nodes').select(cols));
  try {
    return must(await base().or(`attrs->>cleared_at.gte.${since},attrs->>hold_set_at.gte.${since}`).limit(500));
  } catch {
    const each = await Promise.all(['cleared_at', 'hold_set_at'].map((k) => base().gte(`attrs->>${k}`, since).limit(500).then(must).catch(() => [])));
    return each.flat();
  }
}

/** What changed since `since` (an ISO time): the catch-up after a gap in the live feed. */
async function changesSince(since) {
  const sb = await supabase();
  const b = sb.schema('brain');
  const [nodes, events, knowledge, edges] = await Promise.all([
    b.from('nodes').select(NODE_COLS).gte('last_seen_at', since).limit(1000).then(must),
    b.from('events').select(EVENT_COLS).gte('at', since).order('at', { ascending: false }).limit(1000).then(must),
    b.from('knowledge').select(KNOW_COLS).gte('created_at', since).limit(500).then(must),
    b.from('edges').select('src,dst,rel').gte('last_fired_at', since).limit(1000).then(must),
  ]);
  // Marking an item Done changes only attrs, not last_seen_at: fetch those too, so a
  // screen whose live feed missed the change (the TV, another phone) still drops it.
  // Putting one on hold or bringing it back is the same: stamped attrs.hold_set_at.
  const stamped = await stampedNodes(b, NODE_COLS, since);
  const extra = stamped.filter((n, i, all) => !nodes.some((x) => x.id === n.id) && all.findIndex((x) => x.id === n.id) === i);
  return { nodes: [...nodes, ...extra], events, knowledge, edges };
}

/** Fold a batch of rows into the brain. */
export function foldIn(d, add) {
  if (!d) return d;
  const seen = new Set(d.edges.map(edgeKey));
  return {
    ...d,
    nodes: mergeRows(d.nodes, add.nodes, newest('last_seen_at')),
    events: mergeRows(d.events, add.events, newest('at')),
    knowledge: mergeRows(d.knowledge, add.knowledge, newest('created_at')),
    edges: add.edges?.length ? [...d.edges, ...add.edges.filter((e) => !seen.has(edgeKey(e)))] : d.edges,
  };
}

/** Fired on window whenever the database says something in the brain changed (TV extras listen). */
export const BRAIN_PING = 'hive:brain-ping';

const POLL_MS = 30_000;     // a safety net under the live feed, while the page is in view
const SLACK_MS = 120_000;   // catch-ups look this far back past the last one, for clock skew

/**
 * The brain, kept current while it's open: loads once, then catches up a
 * quarter second after the database pings 'brain:<household>' (an empty
 * broadcast on any change; supabase/migrations/20261203070000_brain_pings.sql),
 * so what it sees is still decided by row-level security. The live feed can drop (a tablet sleeps, wi-fi
 * blinks, the socket times out), so it also reconnects with backoff and
 * catches up on everything since the last look whenever the feed comes
 * back, the page is shown again, the network returns, and every 30
 * seconds while in view. Facts (knowledge) and links arrive through the
 * catch-ups. `fresh` holds events that arrived after the first load, for
 * the solar view's firings. Returns { data, error, loading, reload, fresh, live }.
 */
export function useBrain(enabled = true) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [fresh, setFresh] = useState([]);
  const [live, setLive] = useState(false);
  const [tick, setTick] = useState(0);
  const known = useRef(new Set());
  // Items marked Done here, by node id: kept over any older copy of the row that
  // arrives later (a catch-up that left before the tap, a late echo).
  const clears = useRef(new Map());
  // Holds put on or taken off here, by node id: { held_at, at }, kept the same way.
  const holds = useRef(new Map());
  const hold = (d) => {
    if (!d || (!clears.current.size && !holds.current.size)) return d;
    return { ...d, nodes: d.nodes.map((n) => {
      const c = clears.current.get(n.id);
      let out = c && !(String(n.attrs?.cleared_at ?? '') >= c) ? { ...n, attrs: { ...(n.attrs ?? {}), cleared_at: c } } : n;
      const h = holds.current.get(n.id);
      if (h && !(String(out.attrs?.hold_set_at ?? '') >= h.at)) out = { ...out, attrs: holdAttrs(out.attrs, h.held_at, h.at) };
      return out;
    }) };
  };

  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    let sbRef = null;
    let channel = null;
    let retry = null;
    let tries = 0;
    let lastLook = Date.now();
    let catching = null;

    const arrived = (events) => {
      const added = events.filter((e) => !known.current.has(e.id));
      for (const e of added) known.current.add(e.id);
      if (added.length) setFresh((f) => [...f, ...added.map((e) => ({ ...e, seenAt: Date.now() }))].slice(-40));
    };
    let again = false;
    const catchUp = () => {
      if (!alive) return catching;
      if (catching) { again = true; return catching; } // a ping mid-fetch: look once more after
      const since = new Date(lastLook - SLACK_MS).toISOString();
      const started = Date.now();
      catching = changesSince(since).then((add) => {
        if (!alive) return;
        lastLook = started;
        arrived(add.events);
        setData((d) => hold(foldIn(d, add)));
      }).catch(() => {}).finally(() => {
        catching = null;
        if (again && alive) { again = false; catchUp(); }
      });
      return catching;
    };
    // The database pings 'brain:<household>' on every change; a burst of them is one catch-up.
    let soon = null;
    const ping = () => {
      try { window.dispatchEvent(new Event(BRAIN_PING)); } catch { /* no window */ }
      if (!soon) soon = setTimeout(() => { soon = null; catchUp(); }, 250);
    };

    const subscribe = (sb, hid) => {
      if (!alive) return;
      if (channel) sb.removeChannel(channel);
      // A channel we replaced or removed reports CLOSED too: only the current one may trigger a retry.
      const ch = sb.channel(`brain:${hid}`, { config: { private: true } });
      channel = ch;
      ch.on('broadcast', { event: 'brain' }, ping)
        .subscribe((status) => {
          if (!alive || channel !== ch) return;
          if (status === 'SUBSCRIBED') {
            setLive(true);
            if (tries > 0) catchUp(); // back after a drop: pick up what was missed
            tries = 0;
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            setLive(false);
            clearTimeout(retry);
            tries++;
            retry = setTimeout(() => subscribe(sb, hid), Math.min(30_000, 1000 * 2 ** Math.min(tries, 5)));
          }
        });
    };

    loadBrain().then((d) => {
      if (!alive) return;
      known.current = new Set(d.events.map((e) => e.id));
      lastLook = Date.now();
      setData(hold(d)); setError(null);
    }).catch((e) => alive && setError(e));
    supabase().then(async (sb) => {
      sbRef = sb;
      const { data: hid } = await sb.schema('core').rpc('my_household');
      if (!hid) return; // no household: the 30-second catch-up still runs
      try { await sb.realtime.setAuth(); } catch { /* newer clients set it themselves */ }
      subscribe(sb, hid);
    }).catch(() => {});

    const shown = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const onShow = () => { if (shown()) catchUp(); };
    const poll = setInterval(() => { if (shown()) catchUp(); }, POLL_MS);
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('online', onShow);
    window.addEventListener('focus', onShow);
    return () => {
      alive = false;
      clearInterval(poll); clearTimeout(retry); clearTimeout(soon);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('online', onShow);
      window.removeEventListener('focus', onShow);
      if (channel && sbRef) sbRef.removeChannel(channel);
    };
  }, [enabled, tick]);

  // A change made here (clearing an item) shows at once, before the feed echoes it.
  const patchNode = (id, patch) => setData((d) => (d ? { ...d, nodes: d.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) } : d));
  /**
   * Mark a Needs you item Done (every node it covers): gone from every count
   * here at once, saved, and the home badge told. Throws if it couldn't save.
   */
  const markDone = async (nodes) => {
    const list = Array.isArray(nodes) ? nodes : [nodes];
    const at = new Date().toISOString();
    for (const n of list) clears.current.set(n.id, at);
    setData(hold);
    const saved = await Promise.allSettled(list.map((n) => clearWaiting(n, at)));
    const failed = saved.map((r, i) => (r.status === 'rejected' ? list[i] : null)).filter(Boolean);
    for (const n of failed) { clears.current.delete(n.id); patchNode(n.id, { attrs: n.attrs ?? {} }); }
    try { window.dispatchEvent(new Event(BRAIN_CLEARED)); } catch { /* no window */ }
    if (failed.length) throw saved.find((r) => r.status === 'rejected').reason;
  };
  /**
   * Put a Needs you item on hold (on = true) or bring it back (on = false),
   * for every node given: it moves between Needs you and On hold here at
   * once, is saved, and the home badge is told. Throws if it couldn't save.
   */
  const markHeld = async (nodes, on) => {
    const list = Array.isArray(nodes) ? nodes : [nodes];
    const at = new Date().toISOString();
    const heldAt = on ? at : null;
    for (const n of list) holds.current.set(n.id, { held_at: heldAt, at });
    setData(hold);
    const saved = await Promise.allSettled(list.map((n) => setHold(n, heldAt, at)));
    const failed = saved.map((r, i) => (r.status === 'rejected' ? list[i] : null)).filter(Boolean);
    for (const n of failed) { holds.current.delete(n.id); patchNode(n.id, { attrs: n.attrs ?? {} }); }
    try { window.dispatchEvent(new Event(BRAIN_CLEARED)); } catch { /* no window */ }
    if (failed.length) throw saved.find((r) => r.status === 'rejected').reason;
  };
  return { data, error, loading: enabled && !data && !error, reload: () => setTick((t) => t + 1), fresh, live, patchNode, markDone, markHeld };
}

/**
 * A node's attrs with its hold set (an ISO time) or taken off (null), stamped
 * `hold_set_at` so a later, older copy of the row can't undo it. Taking a hold
 * off forgets when it was last checked too.
 */
export function holdAttrs(attrs, heldAt, at) {
  const out = { ...(attrs ?? {}), hold_set_at: at };
  if (heldAt) out.held_at = heldAt;
  else { delete out.held_at; delete out.held_asked_at; }
  return out;
}

/** Save a hold on one node (heldAt an ISO time), or take it off (null). */
export async function setHold(node, heldAt, at = new Date().toISOString()) {
  const sb = await supabase();
  const attrs = holdAttrs(node.attrs, heldAt, at);
  const rows = must(await sb.schema('brain').from('nodes').update({ attrs }).eq('id', node.id).select('id'));
  if (!rows?.length) throw new Error('Only the person whose work it is can put it on hold.');
  return attrs;
}

/** Mark a piece of work handled: it leaves Needs you until it asks again. */
export async function clearWaiting(node, at = new Date().toISOString()) {
  const sb = await supabase();
  const attrs = { ...(node.attrs ?? {}), cleared_at: at };
  const rows = must(await sb.schema('brain').from('nodes').update({ attrs }).eq('id', node.id).select('id'));
  if (!rows?.length) throw new Error('Only the person whose work it is can clear it.');
  return attrs;
}

const MSG_COLS = 'id,from_user,to_user,from_node,reply_to,body,created_at,read_at';

/**
 * Messages between household members' Claudes, for the signed-in person:
 * only the ones they sent or were sent (row-level security). New ones arrive
 * live, and are fetched again whenever the page comes back into view, the
 * feed reconnects, and every 30 seconds in view. Until the database has
 * messages, `ready` stays false and nothing else breaks.
 * Returns { ready, messages, mates, send, markRead }.
 */
export function useMessages(enabled = true) {
  const [state, setState] = useState({ ready: false, messages: [], mates: [] });
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    let channel = null;
    let sbRef = null;
    let retry = null;
    let tries = 0;
    const fetchAll = async () => {
      const sb = await supabase();
      const b = sb.schema('brain');
      const [msgs, mates] = await Promise.all([
        b.from('messages').select(MSG_COLS).order('created_at', { ascending: false }).limit(100),
        b.rpc('housemates'),
      ]);
      if (!alive || msgs.error) return false;
      setState({ ready: true, messages: msgs.data ?? [], mates: mates.data ?? [] });
      return true;
    };
    let soon = null;
    const ping = () => { if (!soon) soon = setTimeout(() => { soon = null; fetchAll().catch(() => {}); }, 250); };
    const subscribe = (sb, uid) => {
      if (!alive) return;
      if (channel) sb.removeChannel(channel);
      const ch = sb.channel(`brain-msg:${uid}`, { config: { private: true } });
      channel = ch;
      ch.on('broadcast', { event: 'messages' }, ping)
        .subscribe((status) => {
          if (!alive || channel !== ch) return;
          if (status === 'SUBSCRIBED') { if (tries > 0) fetchAll().catch(() => {}); tries = 0; }
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            clearTimeout(retry); tries++;
            retry = setTimeout(() => subscribe(sb, uid), Math.min(30_000, 1000 * 2 ** Math.min(tries, 5)));
          }
        });
    };
    fetchAll().then(async (ok) => {
      if (!ok) return;
      sbRef = await supabase();
      const uid = (await sbRef.auth.getSession()).data?.session?.user?.id;
      if (!uid || !alive) return;
      try { await sbRef.realtime.setAuth(); } catch { /* newer clients set it themselves */ }
      subscribe(sbRef, uid);
    }).catch(() => {});
    const shown = () => document.visibilityState !== 'hidden';
    const onShow = () => { if (shown()) fetchAll().catch(() => {}); };
    const poll = setInterval(onShow, POLL_MS);
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('online', onShow);
    return () => {
      alive = false; clearInterval(poll); clearTimeout(retry); clearTimeout(soon);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('online', onShow);
      if (channel && sbRef) sbRef.removeChannel(channel);
    };
  }, [enabled]);

  const send = async (to, body, replyTo = null) => {
    const sb = await supabase();
    const out = must(await sb.schema('brain').rpc('message', { who: to, body, reply: replyTo }));
    // Tell their phone (Hive notifications); the message is sent either way.
    if (out?.id) callApi('/api/notify/message', { method: 'POST', body: { id: out.id } });
    return out;
  };
  const markRead = async (ids) => {
    if (!ids.length) return;
    const sb = await supabase();
    must(await sb.schema('brain').rpc('mark_read', { ids }));
    const at = new Date().toISOString();
    setState((s) => ({ ...s, messages: s.messages.map((m) => (ids.includes(m.id) && !m.read_at ? { ...m, read_at: at } : m)) }));
  };
  return { ...state, send, markRead };
}

const STREAM_COLS = 'id,node_id,at,kind,tool,body';
const STREAM_POLL_MS = 4000;

/**
 * The live stream of the person's own sessions (brain.stream, owner only):
 * the newest `limit` steps of the sessions in `ids`, then each new step as
 * it lands. The database pings the private channel 'brain-stream:<user>'
 * (an empty broadcast, supabase/migrations/20261216180000_brain_stream.sql)
 * and this fetches only the rows after the last one it holds; a slow poll
 * under it covers a dropped socket. `older()` loads earlier steps.
 * Returns { rows, loading, live, older, hasOlder }.
 */
export function useStream(ids, me, enabled = true, limit = 400) {
  const key = [...ids].sort().join(',');
  const [state, setState] = useState({ rows: [], loading: true, live: false, hasOlder: false });
  const olderRef = useRef(async () => {});
  useEffect(() => {
    if (!enabled || !me || !key) { setState({ rows: [], loading: false, live: false, hasOlder: false }); return undefined; }
    const list = key.split(',');
    let alive = true;
    let channel = null;
    let sbRef = null;
    let retry = null;
    let tries = 0;
    let last = 0;
    let first = Infinity;
    let busy = false;
    let again = false;
    const fold = (add, extra = {}) => setState((s) => {
      const byId = new Map(s.rows.map((r) => [r.id, r]));
      for (const r of add) byId.set(r.id, r);
      const rows = [...byId.values()].sort((a, b) => a.id - b.id);
      return { ...s, rows, ...extra };
    });
    const q = async () => (await supabase()).schema('brain').from('stream').select(STREAM_COLS).in('node_id', list);
    const fresh = async () => {
      if (!alive) return;
      if (busy) { again = true; return; }
      busy = true;
      try {
        const sb = await supabase();
        const rows = must(await sb.schema('brain').from('stream').select(STREAM_COLS).in('node_id', list).gt('id', last).order('id', { ascending: true }).limit(500));
        if (alive && rows.length) { last = rows[rows.length - 1].id; fold(rows); }
      } catch { /* the next ping or poll tries again */ } finally {
        busy = false;
        if (again && alive) { again = false; fresh(); }
      }
    };
    olderRef.current = async () => {
      try {
        const sb = await supabase();
        const rows = must(await sb.schema('brain').from('stream').select(STREAM_COLS).in('node_id', list).lt('id', first).order('id', { ascending: false }).limit(300));
        if (!alive) return;
        if (rows.length) first = rows[rows.length - 1].id;
        fold(rows, { hasOlder: rows.length === 300 });
      } catch { /* leave the button for another try */ }
    };
    setState((s) => ({ ...s, loading: true }));
    q().then(async (b) => {
      const rows = must(await b.order('id', { ascending: false }).limit(limit)).reverse();
      if (!alive) return;
      if (rows.length) { last = rows[rows.length - 1].id; first = rows[0].id; }
      setState((s) => ({ ...s, rows, loading: false, hasOlder: rows.length === limit }));
    }).catch(() => alive && setState((s) => ({ ...s, loading: false })));

    const subscribe = (sb) => {
      if (!alive) return;
      if (channel) sb.removeChannel(channel);
      const ch = sb.channel(`brain-stream:${me}`, { config: { private: true } });
      channel = ch;
      ch.on('broadcast', { event: 'stream' }, fresh).subscribe((status) => {
        if (!alive || channel !== ch) return;
        if (status === 'SUBSCRIBED') { setState((s) => ({ ...s, live: true })); if (tries > 0) fresh(); tries = 0; }
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setState((s) => ({ ...s, live: false }));
          clearTimeout(retry);
          tries++;
          retry = setTimeout(() => subscribe(sb), Math.min(30_000, 1000 * 2 ** Math.min(tries, 5)));
        }
      });
    };
    supabase().then(async (sb) => {
      sbRef = sb;
      try { await sb.realtime.setAuth(); } catch { /* newer clients set it themselves */ }
      subscribe(sb);
    }).catch(() => {});
    const shown = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const poll = setInterval(() => { if (shown()) fresh(); }, STREAM_POLL_MS);
    const onShow = () => { if (shown()) fresh(); };
    document.addEventListener('visibilitychange', onShow);
    return () => {
      alive = false;
      clearInterval(poll); clearTimeout(retry);
      document.removeEventListener('visibilitychange', onShow);
      if (channel && sbRef) sbRef.removeChannel(channel);
    };
  }, [key, me, enabled, limit]);
  return { ...state, older: () => olderRef.current() };
}
