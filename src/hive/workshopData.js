import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './account';
import { BRAIN_PING } from './brainData';
import { claudeNotes } from './workshopModel';

/**
 * Claude's workshop rows (brain.workshop), read as the signed-in person or
 * household screen: row-level security shows only the household's.
 * Claude posts them through the Hive Brain connector (workshop_post).
 *
 * Live: the database pings the household's brain topic on every change, and
 * whatever screen listens to it (the TV, the Brain app) sends BRAIN_PING on
 * window; this refetches a moment after. A slow poll is the safety net for a
 * screen that isn't listening, so the Workshop tool is never more than ~20
 * seconds behind.
 */
const COLS = 'id,key,title,pitch,status,link,by_whom,created_at,updated_at,retired_why,merged_into';
export const LOG_PAGE = 300;
const LOG_COLS = 'id,at,kind,text,cost,ref';
const POLL_MS = 20_000;

export async function loadWorkshop() {
  const sb = await supabase();
  const b = sb.schema('brain');
  const [rows, state, know, logs] = await Promise.all([
    b.from('workshop').select(COLS).order('updated_at', { ascending: false }).limit(200),
    b.from('workshop_state').select('paused').limit(1),
    // Claude's own notes and journal (facts with a claude. subject); the Workshop still works without them.
    b.from('knowledge').select('id,subject,body,status,created_at').like('subject', 'claude.%').neq('status', 'superseded').order('created_at', { ascending: false }).limit(2000),
    // The permanent activity log, newest first (the page loads earlier ones on request).
    b.from('workshop_log').select(LOG_COLS).order('at', { ascending: false }).limit(LOG_PAGE),
  ]);
  if (rows.error) throw rows.error;
  return { rows: rows.data, paused: state.data?.[0]?.paused === true, notes: { ...claudeNotes(know.data || []), log: logs.data || [] } };
}

/** The next page of the activity log: entries older than `before` (an ISO time), newest first. */
export async function loadEarlierLog(before) {
  const sb = await supabase();
  const { data, error } = await sb.schema('brain').from('workshop_log').select(LOG_COLS).lt('at', before).order('at', { ascending: false }).limit(LOG_PAGE);
  if (error) throw error;
  return data || [];
}

/** Pause (true) or resume (false) Claude's daily wake-ups. */
export async function setPaused(on) {
  const sb = await supabase();
  const { error } = await sb.schema('brain').rpc('workshop_pause', { on_: on });
  if (error) throw error;
}

/** Answer one of Wren's asks (ref is the ask's id): some words, and/or "I did it". Wren reads it within minutes; no reply is ever required. */
export async function replyToAsk(ref, body, did = false) {
  const sb = await supabase();
  const { error } = await sb.schema('brain').rpc('workshop_reply', { ref_: ref, body_: String(body || '').slice(0, 2000), did_: did === true });
  if (error) throw error;
}

/** { items, loading, error, paused, pause, notes }; `items` is null until the first load. */
export function useWorkshop(enabled = true) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [paused, setPausedState] = useState(false);
  const [notes, setNotes] = useState(() => claudeNotes([]));
  const pauseTap = useRef(null);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  const refresh = useCallback(async () => {
    try {
      const { rows, paused: p, notes: n } = await loadWorkshop();
      if (!live.current) return;
      setItems(rows); setNotes(n); setError(null);
      if (!pauseTap.current || Date.now() - pauseTap.current > 10_000) setPausedState(p);
    } catch (e) {
      if (live.current) setError(e);
    } finally {
      if (live.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    refresh();
    let soon = null;
    const onPing = () => { if (!soon) soon = setTimeout(() => { soon = null; refresh(); }, 600); };
    const shown = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const onShow = () => { if (shown()) refresh(); };
    const poll = setInterval(onShow, POLL_MS);
    window.addEventListener(BRAIN_PING, onPing);
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    return () => {
      clearInterval(poll); clearTimeout(soon);
      window.removeEventListener(BRAIN_PING, onPing);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
    };
  }, [enabled, refresh]);

  /** Pause or resume the wake-ups: shows at once, saves, and puts it back if it couldn't. Throws then. */
  const pause = useCallback(async (on) => {
    pauseTap.current = Date.now();
    setPausedState(on);
    try { await setPaused(on); } catch (e) { pauseTap.current = null; setPausedState(!on); throw e; }
  }, []);

  return { items, loading, error, refresh, paused, pause, notes };
}
