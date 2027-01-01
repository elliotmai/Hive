import { useEffect, useMemo, useRef, useState } from 'react';
import { BatteryWarning, BeerStein, Brain, ChatsCircle, Cow, Cloud, CloudRain, CloudSun, Flask, Lightbulb, Megaphone, Pulse, Sun, Ticket, Terminal, Television } from '@phosphor-icons/react';
import { callApi } from '@/data/api';
import { demoMode } from '@/data/sources';
import { useTick } from '@/hooks/useTick';
import { householdMessage, pairAsScreen, supabase, useHiveUser } from './account';
import { BRAIN_PING, useBrain } from './brainData';
import { SAMPLE_TICKETS, SAMPLE_WORKSHOP, useDemoBrain } from './tvDemo';
import { useWorkshop } from './workshopData';
import { ideasToday, latestIdea } from './workshopModel';
import { SolarCanvas } from './SolarCanvas';
import { signals, useLiveBoard } from './widgets';
import { askKeys, chimeFor, claudeLimit, compactCount, crawlLine, crawls, drift, feed, fireFor, isNight, laneFor, lanes, planets, stats, tally, ticker, tvClock, OWNER_COLOR, SPACE_COLOR } from './tvModel';
import { chime } from './tvChime';
import { useWorld } from './shell/theme';
import { TV_THEMES } from './themes';
import { DEFAULT_LOOK, fromSaved } from './look';
import { useScreenTheme } from './useScreenTheme';
import { useStored } from '@/hooks/useStored';
import { useTheme } from '@/context/ThemeContext';
import '@/styles/tv.css';

/**
 * Hive TV: the living-room screen at hive.flyingdoublemranch.com/tv, opened
 * full screen by the Hive TV Android app (tv-app/).
 *
 * Laid out on a fixed 1920 × 1080 stage scaled to the screen, so it looks the
 * same on any TV. Left: the brain's solar system, live, with the household's
 * numbers in its corner. Right: a lane per running session with its pulse,
 * and the brain feed. Top: whose move it is (you / claude / done), weather
 * and the clock. Bottom: the notice ticker, which carries Claude's latest
 * Workshop idea and what it is thinking about. When something reports, its
 * planet fires, its lane lights up and the feed gets the line.
 *
 * It signs in as a household screen (a pairing code from an owner's Hive,
 * Settings, Household screen), so it sees what the household sees: never
 * anyone's private work, prompts or personal apps.
 */
export function TV() {
  const { user, ready } = useHiveUser();
  const scale = useStageScale();
  const demo = demoMode(); // /tv?demo: sample data, no sign-in (previews and screenshots)
  // The TV wears the original or a painted world, picked from its owner's phone (Settings, Household screen).
  const { hiveTheme, setHiveTheme } = useTheme();
  const [, setLook] = useStored('hive.look', DEFAULT_LOOK);
  useScreenTheme(Boolean(user?.screen), (theme) => { setLook((l) => ({ ...DEFAULT_LOOK, ...fromSaved(l), theme, wallpaper: 'own' })); setHiveTheme(theme); });
  useEffect(() => { if (!TV_THEMES.includes(hiveTheme)) setHiveTheme('classic'); }, [hiveTheme, setHiveTheme]);
  useEffect(() => { // /tv?demo&theme=rain: look at one
    const t = demo && new URLSearchParams(window.location.search).get('theme');
    if (t) setHiveTheme(t);
  }, [demo, setHiveTheme]);
  const strip = stripMode(); // /tv?strip: just the notice strip, drawn over a show by the Android app
  if (!ready) return <div className={strip ? 'tv-root strip' : 'tv-root'} />;
  if (strip) {
    // Signed out: stay see-through (the app reloads this page once the TV is paired).
    return (
      <div className="tv-root strip">
        <div className="tv-stage strip" style={{ transform: `scale(${scale})` }}>
          {user || demo ? <Dashboard scale={scale} demo={demo} strip /> : null}
        </div>
      </div>
    );
  }
  return (
    <div className="tv-root">
      <div className="tv-stage" style={{ transform: `scale(${scale})` }}>
        {user || demo ? <Dashboard scale={scale} demo={demo} /> : <Pair />}
      </div>
    </div>
  );
}

/** /tv?strip: the thin notice strip the Android app draws over other apps. */
const stripMode = () => new URLSearchParams(window.location.search).has('strip');

/** How much to scale the 1920 × 1080 stage (or the 1920 × 72 strip) to fit the window. */
function useStageScale() {
  const get = () => (stripMode() ? window.innerWidth / 1920 : Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
  const [s, setS] = useState(get);
  useEffect(() => {
    const on = () => setS(get());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return s;
}

/* ---------------------------------------------------------------- pair --- */

function Pair() {
  const world = useWorld();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const input = useRef(null);
  useEffect(() => { input.current?.focus(); }, []);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await pairAsScreen(code); } catch (x) { setErr(householdMessage(x)); }
    setBusy(false);
  };
  return (
    <div className="tv-pair">
      <Television size={120} weight={world ? 'fill' : 'duotone'} />
      <h1>Hive TV</h1>
      <p>On your phone, open Hive, then Settings, Household screen, and add a screen. Type its code here with the remote.</p>
      <form onSubmit={submit}>
        <input ref={input} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={9}
          autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="ABCD-EF23" aria-label="Screen code" />
        <button type="submit" disabled={busy || code.replace(/[^A-Z0-9]/gi, '').length < 8}>{busy ? 'Connecting…' : 'Connect'}</button>
      </form>
      {err && <p className="tv-err" role="alert">{err}</p>}
    </div>
  );
}

/* ----------------------------------------------------------- dashboard --- */

const LIT_MS = 1600;
const MODEL_MS = 5000; // the lists, counts and planets refresh at most this often; firings stay instant

/**
 * `value`, passed on at most once every `ms`: a busy brain sends several
 * events a second, and redoing every list for each one made the TV stutter.
 * The first value goes through straight away; later ones wait their turn.
 */
function useSettled(value, ms) {
  const [held, setHeld] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    if (value === held) return undefined;
    const wait = Math.max(0, last.current + ms - Date.now());
    const id = setTimeout(() => { last.current = Date.now(); setHeld(value); }, held ? wait : 0);
    return () => clearTimeout(id);
  }, [value, held, ms]);
  return held;
}

function Dashboard({ scale, demo, strip = false }) {
  // The original TV (a solar system in space), or a painted world's lanterns: same facts, two faces.
  const world = useWorld();
  const tone = world ? 'fill' : 'duotone';
  const colors = world ? OWNER_COLOR : SPACE_COLOR;
  const dot = world ? ', ' : ' · ';
  const now = useTick(15_000);
  const date = new Date(now);
  const real = useBrain(!demo);
  const sample = useDemoBrain(demo);
  const { data: liveBrain, fresh, live } = demo ? sample : real;
  const brain = useSettled(liveBrain, MODEL_MS);
  const { data: board } = useLiveBoard();
  const extras = useExtras(!demo);
  const tickets = demo ? SAMPLE_TICKETS : extras.tickets;
  const shop = useWorkshop(!demo);
  const drinks = demo ? 2 : extras.drinks;
  const [lit, setLit] = useState({}); // lane id → when it lit
  const solar = useRef(null); // the solar view's fire(planetId)
  const seen = useRef(new Set());

  const nodes = useMemo(() => brain?.nodes || [], [brain]);
  const events = useMemo(() => brain?.events || [], [brain]);
  const me = demo ? null : extras.me;
  const L = useMemo(() => lanes(nodes, events, now, { me }), [nodes, events, now, me]);
  const T = useMemo(() => tally(nodes, events, now, me), [nodes, events, now, me]);
  const F = useMemo(() => feed(nodes, events), [nodes, events]);
  const C = useMemo(() => crawls(nodes, now), [nodes, now]);
  const out = useMemo(() => claudeLimit(events, now), [events, now]);
  const P = useMemo(() => planets(nodes, events, now, { edges: brain?.edges || [] }), [nodes, events, now, brain]);
  const S = useMemo(() => stats(nodes, events, brain?.knowledge || [], now), [nodes, events, brain, now]);
  const sig = useMemo(() => signals(board, date), [board, Math.floor(now / 60_000)]); // eslint-disable-line react-hooks/exhaustive-deps
  const ideas = demo ? SAMPLE_WORKSHOP : shop.items;
  const resting = !demo && shop.paused; // Claude's wake-ups are paused: no workshop news
  const newestIdea = useMemo(() => (resting ? null : latestIdea(ideas)?.title || null), [ideas, resting]);
  const thinking = resting ? '' : demo ? 'How small a robot can be and still be useful.' : shop.notes?.thinking || '';
  const ideaCount = useMemo(() => ideasToday(ideas, now), [ideas, Math.floor(now / 60_000)]); // eslint-disable-line react-hooks/exhaustive-deps
  const notices = useMemo(() => ticker({
    weather: board?.weather, choresLeft: sig.choresLeft, idea: newestIdea, thinking, now: date,
  }), [board, sig, newestIdea, thinking]); // eslint-disable-line react-hooks/exhaustive-deps

  // Something reported: fire its planet, light its lane.
  useEffect(() => {
    for (const e of fresh) {
      if (seen.current.has(e.id)) continue;
      seen.current.add(e.id);
      solar.current?.(fireFor(e, nodes, P));
      const lane = laneFor(e, nodes);
      if (lane) setLit((m) => ({ ...m, [lane]: Date.now() }));
    }
  }, [fresh, nodes]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!Object.keys(lit).length) return undefined;
    const id = setTimeout(() => setLit((m) => Object.fromEntries(Object.entries(m).filter(([, t]) => Date.now() - t < LIT_MS))), LIT_MS);
    return () => clearTimeout(id);
  }, [lit]);

  // Chime when something new needs you (not on the first look, at night, or twice in 20 seconds).
  const asked = useRef(null);
  const chimed = useRef(0);
  const askList = useMemo(() => (brain && !demo ? askKeys(nodes, events, now, me) : null), [brain, demo, nodes, events, now, me]);
  useEffect(() => {
    if (strip || !askList || !extras.loaded) return; // never chime over a show; wait to know whose Needs you it is
    const at = chimeFor(asked.current, askList, { last: chimed.current, night: isNight(new Date()) });
    if (at) { chimed.current = at; chime(); }
    asked.current = askList;
  }, [askList]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reload once a night, so a TV left on for weeks starts each day fresh.
  useEffect(() => {
    const id = setInterval(() => { const d = new Date(); if (d.getHours() === 4 && d.getMinutes() < 2) window.location.reload(); }, 60_000);
    return () => clearInterval(id);
  }, []);

  const { x, y } = drift(date);
  const wx = board?.weather;
  const today = wx?.days?.[0];
  const WxIcon = { sun: Sun, partly: CloudSun, cloud: Cloud, rain: CloudRain }[wx?.code] || Cloud;

  if (strip) {
    return (
      <footer className="tv-strip" aria-label="Hive notices">
        <div className="lbl"><Megaphone size={34} weight="fill" />{world ? 'Hive' : 'HIVE'}</div>
        <div className="tally">
          <span className={T.you ? 'you on' : 'you'}><b>{T.you}</b> need{T.you === 1 ? 's' : ''} you</span>
          <span className="claude"><b>{T.claude}</b> Claude working</span>
        </div>
        <div className="track">
          <div className="run" style={{ animationDuration: `${Math.max(30, notices.length * 9)}s` }}>
            {[0, 1].map((k) => notices.map((n, i) => <span key={`${k}-${i}`} className={n.tone}>{n.text}</span>))}
          </div>
        </div>
        <div className="clk">{tvClock(date)}</div>
      </footer>
    );
  }

  return (
    <div className="tv-mix" style={{ '--dx': `${x}px`, '--dy': `${y}px` }}>
      <header className="tv-head">
        {world ? (
          <>
            <div className="tv-clock">{tvClock(date)}</div>
            <div className="tv-when">
              <b>{date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</b>
              <span>
                {wx && <><WxIcon size={34} weight="fill" />{wx.now}°{today ? ` low ${today.lo}°` : ` ${wx.desc}`}</>}
                <i className={live ? 'on' : ''} />{live ? 'Live' : 'Connecting'}
              </span>
            </div>
          </>
        ) : <div className="tv-live"><i className={live ? 'on' : ''} />HIVE · LIVE</div>}
        <div className="tv-tally">
          <div className="you"><b>{T.you}</b>{world ? 'You' : 'you'}</div>
          <div className="claude"><b>{T.claude}</b>{world ? 'Claude' : 'claude'}</div>
          <div className="done"><b>{T.nothing}</b>{world ? 'Done' : 'done'}</div>
        </div>
        {!world && wx && <div className="tv-wx"><WxIcon size={40} weight="duotone" /><b>{wx.now}°</b>{today ? `low ${today.lo}°` : wx.desc}</div>}
        {!world && <div className="tv-clock">{tvClock(date)}</div>}
      </header>

      <div className="tv-sky">
        <Solar planets={P} fireRef={solar} scale={scale} />
        {!brain && <div className="tv-wait">Connecting to the brain…</div>}
        {out && (
          <div className="tv-limit" role="status">
            <BatteryWarning size={40} weight="fill" />
            <span><b>Claude is out of usage</b>{out.resetsAt ? `${dot}back ${backAt(out.resetsAt, now)}` : `${dot}back soon`}</span>
          </div>
        )}
        {C.length > 0 && <CrawlCard crawls={C} />}
        {brain && (
          <div className="tv-chips" aria-label="Today">
            <div className="tv-chip"><Terminal size={34} weight={tone} /><b>{compactCount(S.sessions)}</b><span>sessions</span></div>
            <div className="tv-chip"><ChatsCircle size={34} weight={tone} /><b>{compactCount(demo ? S.prompts : Math.max(extras.prompts ?? 0, S.prompts))}</b><span>prompts</span></div>
            <div className="tv-chip"><Brain size={34} weight={tone} /><b>{compactCount(S.replies)}</b><span>replies</span></div>
            {tickets?.open != null && <div className="tv-chip"><Ticket size={34} weight={tone} /><b>{compactCount(tickets.open)}</b><span>ticket{tickets.open === 1 ? '' : 's'} open</span></div>}
            <div className="tv-chip"><Lightbulb size={34} weight={tone} /><b>{compactCount(S.facts)}</b><span>learned</span></div>
            <div className="tv-chip"><Flask size={34} weight={tone} /><b>{compactCount(ideaCount)}</b><span>new idea{ideaCount === 1 ? '' : 's'}</span></div>
            {(drinks != null || me) && <div className="tv-chip drinks"><BeerStein size={34} weight={tone} /><b>{drinks == null ? '–' : compactCount(drinks)}</b><span>drink{drinks === 1 ? '' : 's'} today</span></div>}
          </div>
        )}
      </div>

      <aside className="tv-side">
        <div className="tv-lanes">
          {L.map((l) => (
            <div key={l.id} className={`tv-lane ${l.owner}${lit[l.id] ? ' hit' : ''}`} style={{ '--c': colors[l.owner] || colors.claude }}>
              {world ? <i className="lamp" /> : <div className="bar" />}
              <div className="txt">
                <h4>{l.title}</h4>
                <p>{[l.planet, l.step, ago(l.at, now)].filter(Boolean).join(dot)}</p>
              </div>
              <div className="st">
                <b>{l.status}</b>
                <div className="spark">{l.pulse.map((v, i) => <i key={i} style={{ height: `${4 + Math.min(18, v * 5)}px`, opacity: v ? 0.9 : 0.25 }} />)}</div>
              </div>
            </div>
          ))}
          {T.you > L.filter((l) => l.owner === 'you').length && (
            <div className="tv-more">+{T.you - L.filter((l) => l.owner === 'you').length} more need you</div>
          )}
          {T.held > 0 && <div className="tv-more held">{T.held} on hold</div>}
          {brain && !L.length && <div className="tv-empty">No Claude sessions running right now.</div>}
        </div>
        <div className="tv-feed">
          <h3><Pulse size={26} weight="bold" /> Brain feed</h3>
          {F.map((f) => (
            <div key={f.id} className="row"><em>{tvClock(new Date(f.at))}</em><b style={{ color: f.you ? colors.you : f.color }}>{f.who}</b> {f.text}</div>
          ))}
        </div>
      </aside>

      <footer className="tv-ticker">
        <div className="lbl"><Megaphone size={34} weight="fill" />{world ? 'Notices' : 'NOTICE'}</div>
        <div className="track">
          <div className="run" style={{ animationDuration: `${Math.max(30, notices.length * 9)}s` }}>
            {[0, 1].map((k) => notices.map((n, i) => <span key={`${k}-${i}`} className={n.tone}>{n.text}</span>))}
          </div>
        </div>
      </footer>
    </div>
  );
}

/** "at 3:00 PM", or "tomorrow at 9:00 AM", or "Fri at 9:00 AM". */
const backAt = (iso, now) => {
  const d = new Date(iso);
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = (x) => new Date(x).toDateString();
  if (day(d) === day(now)) return `at ${t}`;
  if (day(d) === day(now + 86_400_000)) return `tomorrow at ${t}`;
  return `${d.toLocaleDateString([], { weekday: 'short' })} at ${t}`;
};

const ago = (at, now) => {
  const m = Math.round((now - Date.parse(at)) / 60_000);
  if (!(m >= 0)) return '';
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 48 * 60 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};

/* --------------------------------------------------------------- data --- */

/**
 * What /api/hive/tv adds: open tickets (only the owner's household gets
 * them), how many drinks the screen's owner logged today, and the
 * household's prompts today (private in the brain, so counted there).
 * Asked every 5 minutes, at most every 30 seconds while the brain is busy
 * (prompts), and again a moment after a drink is logged: the
 * database pings the private topic 'tv-drinks:<owner>' (no drink in it) on
 * any drink write (supabase/migrations/20261203060000_tv_drink_pings.sql).
 */
/* One breed at a time; when several are crawling, show each for a few seconds in turn. */
const CRAWL_TURN_MS = 8000;
function CrawlCard({ crawls: list }) {
  const world = useWorld();
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (list.length < 2) return undefined;
    const id = setInterval(() => setTurn((t) => t + 1), CRAWL_TURN_MS);
    return () => clearInterval(id);
  }, [list.length]);
  const c = list[turn % list.length];
  const prev = turn > 0 && list.length > 1 ? list[(turn - 1) % list.length] : null;
  const row = (x, cls, key) => (
    <div key={key} className={`row ${x.state} ${cls}`} aria-hidden={cls === 'out' || undefined}>
      <div className="top"><b>{x.breed}</b>{x.pct != null && x.state === 'running' && <em>{x.pct}%</em>}</div>
      <div className="line">{crawlLine(x)}</div>
      <div className="bar"><i style={{ width: `${x.pct ?? 0}%` }} /></div>
    </div>
  );
  return (
    <div className="tv-crawl" aria-label="Breed crawls">
      <h3>
        <Cow size={26} weight={world ? 'fill' : 'duotone'} /> Crawling
        {list.length > 1 && (
          <span className="dots" aria-hidden="true">{list.map((x) => <i key={x.id} className={x.id === c.id ? 'on' : ''} />)}</span>
        )}
      </h3>
      {/* The old breed sweeps out to the left as the next one sweeps in from the right. */}
      <div className="crawl-slide">
        {prev && prev.id !== c.id && row(prev, 'out', `out-${turn}`)}
        {row(c, turn > 0 ? 'in' : '', `in-${turn}`)}
      </div>
    </div>
  );
}

function useExtras(on) {
  const [t, setT] = useState({ tickets: null, drinks: null, prompts: null, me: null });
  const [me, setMe] = useState(null);
  const loadRef = useRef(null);
  useEffect(() => {
    if (!on) return undefined;
    let alive = true, again = null;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const num = (v) => (typeof v === 'number' ? v : null);
    const load = () => {
      const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
      return callApi(`/api/hive/tv?tz=${encodeURIComponent(tz)}&since=${encodeURIComponent(midnight.toISOString())}`).then((r) => {
        if (!alive) return;
        if (!r.ok) { clearTimeout(again); again = setTimeout(() => loadRef.current?.(), 20_000); return; } // try again soon, keep what we had
        const who = r.data?.me || null;
        // A reply with a blank (the database hiccuped) never wipes a number we already had.
        setT((p) => ({ tickets: r.data?.tickets || p.tickets, drinks: num(r.data?.drinks) ?? (p.me === who ? p.drinks : null),
                       prompts: num(r.data?.prompts) ?? p.prompts, me: who, loaded: true }));
        setMe(who);
      }).catch(() => { if (alive) { clearTimeout(again); again = setTimeout(() => loadRef.current?.(), 20_000); } });
    };
    loadRef.current = load;
    load();
    const id = setInterval(load, 5 * 60_000);
    // Brain activity can change the prompt count: ask again, at most every 30 seconds.
    let last = Date.now(), later = null;
    const onBrain = () => {
      if (later) return;
      later = setTimeout(() => { later = null; last = Date.now(); load(); }, Math.max(2000, last + 30_000 - Date.now()));
    };
    window.addEventListener(BRAIN_PING, onBrain);
    return () => { alive = false; loadRef.current = null; clearInterval(id); clearTimeout(later); clearTimeout(again); window.removeEventListener(BRAIN_PING, onBrain); };
  }, [on]);

  // A drink logged anywhere shows in a couple of seconds.
  useEffect(() => {
    if (!on || !me) return undefined;
    let alive = true, sbRef = null, channel = null, soon = null, retry = null, tries = 0;
    const ping = () => { clearTimeout(soon); soon = setTimeout(() => loadRef.current?.(), 1500); };
    const subscribe = (sb) => {
      if (!alive) return;
      if (channel) sb.removeChannel(channel);
      // A channel we replaced or removed reports CLOSED too: only the current one may trigger a retry
      // (without this, each resubscribe closed the last channel, which scheduled the next resubscribe, every 2 s).
      const ch = sb.channel(`tv-drinks:${me}`, { config: { private: true } });
      channel = ch;
      ch.on('broadcast', { event: 'drinks' }, ping)
        .subscribe((status) => {
          if (!alive || channel !== ch) return;
          if (status === 'SUBSCRIBED') { if (tries > 0) ping(); tries = 0; }
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            clearTimeout(retry); tries++;
            retry = setTimeout(() => subscribe(sb), Math.min(60_000, 1000 * 2 ** Math.min(tries, 6)));
          }
        });
    };
    supabase().then(async (sb) => {
      sbRef = sb;
      try { await sb.realtime.setAuth(); } catch { /* the client sets it itself on newer versions */ }
      subscribe(sb);
    }).catch(() => {});
    return () => { alive = false; clearTimeout(soon); clearTimeout(retry); if (channel && sbRef) sbRef.removeChannel(channel); };
  }, [on, me]);
  return t;
}

/* -------------------------------------------------------------- solar --- */

function Solar({ planets, fireRef, scale }) {
  const world = useWorld();
  return <SolarCanvas planets={planets} fireRef={fireRef} width={world ? 1220 : 1280} height={world ? 850 : 872} space={!world} scale={scale} maxDpr={1} fps={20} />;
}
