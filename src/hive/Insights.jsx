import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight, ArrowsClockwise, CaretLeft, CaretRight, ArrowUDownLeft, Bug, CheckCircle, Desktop, DeviceMobile, DeviceTablet, Devices,
  EyeSlash, HandTap, Hourglass, MinusCircle, Question, SignOut, Sparkle, Ticket, Warning, WarningCircle,
} from '@phosphor-icons/react';
import '@/styles/insights.css';
import { PERSONAL_APPS, TRACKED, appLabel, coverage } from '@/config/tracking';
import { AppShell, DetailSheet, Module, ShellButton } from './shell';
import { useHiveUser } from './account';
import { fileTicket, loadClickmap, loadInsights, loadRead } from './usage';
import { ghostSrc, heatColor, heatFor, ignoreKey, isGhost, rulerOf, spotsOf, underLoupe } from './insightsModel';

/**
 * Insights: how the household uses Hive and its apps, from public/hive-track.js.
 * Actions only, never what anyone typed. The household's owner sees everyone
 * (or one person); anyone else sees only themselves (netlify/functions/usage.mjs).
 *
 * Four tabs: Click map (taps drawn over the real screen, dead taps as dots),
 * Screens (most used, most tapped, stopped being used, slow, coverage),
 * Paths (paths, forms, hours) and Friction (what got in the way, with
 * Claude's read and a button to make a ticket of it).
 */
const PERIODS = [{ days: 7, name: '7 days' }, { days: 30, name: '30 days' }, { days: 90, name: '90 days' }];
const TABS = [{ key: 'map', label: 'Click map' }, { key: 'screens', label: 'Screens' }, { key: 'paths', label: 'Paths' }, { key: 'friction', label: 'Friction' }];
const DEVICES = [
  { key: 'phone', name: 'Phone', Icon: DeviceMobile, w: 390, h: 844 },
  { key: 'tablet', name: 'Tablet', Icon: DeviceTablet, w: 820, h: 1180 },
  { key: 'desktop', name: 'Laptop', Icon: Desktop, w: 1440, h: 900 },
];

const FRICTION = {
  dead_tap: { name: 'Tapped, nothing happened', Icon: HandTap },
  rage_tap: { name: 'Tapped again and again', Icon: Warning },
  form: { name: 'Left a form half done', Icon: SignOut },
  error: { name: 'Hit an error', Icon: Bug },
  back: { name: 'Backed out within seconds', Icon: ArrowUDownLeft },
  faded: { name: 'Stopped being used', Icon: MinusCircle },
  slow: { name: 'Slow to open', Icon: Hourglass },
  other: { name: 'Worth a look', Icon: Sparkle },
};

const appName = appLabel;

/** "app/kitchenhub" (Hive opening an app) reads as the app's name. */
function screenName(app, screen) {
  if (!screen) return 'Unnamed screen';
  if (app === 'hive') {
    if (screen === 'home') return 'Home screen';
    if (screen.startsWith('app/')) return `Opened ${appName(screen.slice(4))}`;
    if (screen.startsWith('home/')) return `Home: ${screen.slice(5)}`;
  }
  // A built-in app (Notes, Calendar...) is filed under its own name; its one screen is "app/<id>".
  if (screen.startsWith('app/') && screen.slice(4) === app) return `${appName(app)} screen`;
  return screen;
}

const secs = (ms) => (ms == null ? '' : ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s` : `${Math.round(ms / 60000)} min`);
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const hourName = (h) => (h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? 'Noon' : `${h - 12} PM`);
function ago(iso) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (!Number.isFinite(m)) return '';
  if (m < 2) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export function Insights({ onHome, signedIn }) {
  const [days, setDays] = useState(30);
  const [app, setApp] = useState('');
  const [person, setPerson] = useState('');
  const [tab, setTab] = useState('map');
  const [state, setState] = useState({ loading: true });
  const [allApps, setAllApps] = useState(null); // apps seen across everything, kept while one app is picked
  const [nonce, setNonce] = useState(0);
  const [asked, setAsked] = useState(null); // { question, loading, reads }

  useEffect(() => {
    if (!signedIn) return undefined;
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    loadInsights({ app, days, person }).then((r) => {
      if (!live) return;
      if (r.ok) { setState({ loading: false, ...r.data }); if (!app) setAllApps(r.data?.data?.apps || []); }
      else setState({ loading: false, error: r.data?.error || 'Hive couldn’t load insights. Try again in a moment.' });
    });
    return () => { live = false; };
  }, [signedIn, app, days, person, nonce]);

  const d = state.data;
  // Every app Hive knows about (the catalog) plus any that sent data, so a new app shows up with no list to edit here.
  const rows = useMemo(() => coverage(allApps || d?.apps || []), [allApps, d]);
  const apps = useMemo(() => [...TRACKED.map((a) => a.id), ...rows.filter((r) => r.state === 'unknown').map((r) => r.id)], [rows]);
  const seen = allApps || d?.apps || [];
  // The click map needs one app: the picked one, else the busiest.
  const mapApp = app || seen[0]?.app || '';

  const ask = (question) => {
    setTab('friction');
    setAsked({ question, loading: true, reads: [] });
    loadRead({ app, days, person, question }).then((r) => setAsked({ question, loading: false, reads: r.ok ? r.data?.reads || [] : [], failed: !r.ok }));
  };

  const ready = signedIn && d && d.totals?.events > 0;
  return (
    <AppShell app="insights" onHome={onHome}
      actions={<ShellButton icon={ArrowsClockwise} label="Refresh" onClick={() => setNonce((n) => n + 1)} disabled={!signedIn || state.loading} why="Loading" />}
      ask={signedIn ? { placeholder: 'Ask why, like “Why do people leave a form?”', onAsk: ask, busy: asked?.loading } : false}>
      <div className="ins">
        <div className="ins-tabs" role="tablist" aria-label="Insights">
          {TABS.map((t) => (
            <button key={t.key} type="button" role="tab" id={`ins-tab-${t.key}`} aria-controls="ins-panel" aria-selected={tab === t.key}
              onClick={() => setTab(t.key)} onKeyDown={(e) => {
                const i = TABS.findIndex((x) => x.key === tab);
                const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
                if (n == null) return;
                e.preventDefault();
                const next = TABS[(n + TABS.length) % TABS.length].key;
                setTab(next);
                document.getElementById(`ins-tab-${next}`)?.focus();
              }} tabIndex={tab === t.key ? 0 : -1}>{t.label}</button>
          ))}
        </div>

        <div className="ins-filters">
          <div className="ins-seg" role="group" aria-label="Period">
            {PERIODS.map((p) => <button key={p.days} type="button" aria-pressed={days === p.days} onClick={() => setDays(p.days)}>{p.name}</button>)}
          </div>
          <label className="ins-pick"><span className="hs-sr">App</span>
            <select value={app} onChange={(e) => setApp(e.target.value)}>
              <option value="">{tab === 'map' && mapApp ? `Busiest: ${appName(mapApp)}` : 'Every app'}</option>
              {[...new Set([app, ...apps].filter(Boolean))].map((id) => <option key={id} value={id}>{appName(id)}</option>)}
            </select>
          </label>
          {state.owner && state.people?.length > 1 && (
            <label className="ins-pick"><span className="hs-sr">Person</span>
              <select value={person} onChange={(e) => setPerson(e.target.value)}>
                <option value="">Everyone</option>
                {state.people.map((p) => <option key={p.id} value={p.id}>{p.me ? `${p.name} (you)` : p.name}</option>)}
              </select>
            </label>
          )}
        </div>

        <div id="ins-panel" role="tabpanel" aria-labelledby={`ins-tab-${tab}`} className={`ins-panel ${state.loading && d ? 'is-busy' : ''}`} aria-busy={state.loading || undefined}>
          {!signedIn && <Empty title="Sign in to see insights">They come from your household, so they need your Hive account.</Empty>}
          {signedIn && state.loading && !d && <Skeleton />}
          {signedIn && state.error && <Empty title="Insights couldn’t load" retry={() => setNonce((n) => n + 1)}>{state.error}</Empty>}
          {signedIn && state.reason && <Empty title="No household yet">{state.reason}</Empty>}
          {signedIn && d && !d.totals?.events && <Empty title="Nothing recorded yet">Use Hive and its apps for a while, and what gets used, skipped and stuck on shows up here.</Empty>}
          {ready && tab === 'map' && <ClickMap app={mapApp} days={days} person={person} people={state.people || []} nonce={nonce} />}
          {ready && tab === 'screens' && <Screens d={d} days={days} owner={state.owner} people={state.people || []} person={person} rows={rows} />}
          {ready && tab === 'paths' && <Paths d={d} />}
          {ready && tab === 'friction' && <Friction d={d} app={app} days={days} person={person} asked={asked} onAsk={ask} openMap={(a) => { setApp(a); setTab('map'); }} />}
          {signedIn && d && !ready && tab === 'screens' && <Coverage rows={rows} days={days} owner={state.owner} />}
        </div>
      </div>
    </AppShell>
  );
}

function Empty({ title, children, retry }) {
  return (
    <div className="ins-empty">
      <h2>{title}</h2>
      {children ? <p>{children}</p> : null}
      {retry && <button type="button" className="hs-btn" onClick={retry}>Try again</button>}
    </div>
  );
}

function Skeleton() {
  return <div className="ins-skel" aria-label="Loading insights"><i /><i /><i /></div>;
}

/* ------------------------------------------------------------ click map -- */

function ClickMap({ app, days, person, people, nonce }) {
  const [device, setDevice] = useState('phone');
  const [screen, setScreen] = useState(null);
  const [layers, setLayers] = useState({ heat: true, dots: true });
  const [res, setRes] = useState({ loading: true });
  const [open, setOpen] = useState(null);
  const [sel, setSel] = useState(null); // one day of the period (index into the ruler), or null for all of it
  const [lens, setLens] = useState({ x: 50, y: 60 });

  // A new app starts on its busiest screen.
  useEffect(() => { setScreen(null); }, [app]);
  useEffect(() => { setSel(null); }, [app, screen, device, days, person]);

  useEffect(() => {
    if (!app) return undefined;
    let live = true;
    setRes((r) => ({ ...r, loading: true }));
    loadClickmap({ app, days, person, device, screen }).then((r) => {
      if (!live) return;
      if (!r.ok) { setRes({ loading: false, error: r.data?.error || 'The click map couldn’t load.' }); return; }
      const data = r.data?.data;
      // No screen picked yet: take the busiest and load again for just that one.
      if (!screen && data?.screens?.length) { setScreen(data.screens[0].screen ?? ''); return; }
      setRes({ loading: false, data });
      if (!screen || screen === (data?.screens?.[0]?.screen ?? '')) { const first = spotsOf(data?.targets, data?.spots)[0]; if (first) setLens({ x: first.x, y: first.y }); }
    });
    return () => { live = false; };
  }, [app, days, person, device, screen, nonce]);

  const data = res.data;
  const byDevice = new Map((data?.devices || []).map((x) => [x.device, x.taps]));
  const dev = DEVICES.find((x) => x.key === device);
  const spots = data?.spots || [];
  const dead = spots.filter((s) => s.kind === 'dead_tap');
  // Blur a personal app's screen, also when it is Hive's own record of opening it ("app/notes").
  const opened = app === 'hive' && typeof screen === 'string' && screen.startsWith('app/') ? screen.slice(4) : null;
  const personal = PERSONAL_APPS.has(app) || (!!opened && PERSONAL_APPS.has(opened));
  const named = (uid) => people.find((p) => p.id === uid)?.name;
  const ruler = useMemo(() => rulerOf(data?.byDay, days), [data, days]);
  const heat = useMemo(() => heatFor(data, ruler, sel), [data, ruler, sel]);
  const list = useMemo(() => spotsOf(data?.targets, data?.spots), [data]);
  const under = underLoupe(lens, list);
  const step = (d) => {
    if (!list.length) return;
    const i = under ? list.indexOf(under) : -1;
    const n = list[i < 0 ? (d > 0 ? 0 : list.length - 1) : (i + d + list.length) % list.length];
    setLens({ x: n.x, y: n.y });
  };
  const dayTaps = sel == null ? null : ruler[sel];
  if (!app) return <Empty title="Nothing tapped yet">Taps show up here once people use an app.</Empty>;

  return (
    <div className="ins-map">
      <div className="ins-map-tools">
        <div className="ins-screens" role="group" aria-label="Screen">
          {(data?.screens || []).map((s) => (
            <button key={s.screen ?? ''} type="button" aria-pressed={(s.screen ?? '') === screen} onClick={() => setScreen(s.screen ?? '')}>
              <span>{screenName(app, s.screen)}</span>
              <small className="num">{s.taps}{s.dead + s.rage > 0 && <b className="ins-deadct" aria-label={`${s.dead + s.rage} dead`}>{s.dead + s.rage}</b>}</small>
            </button>
          ))}
        </div>
        <div className="ins-maprow">
          <div className="ins-seg ins-dev" role="group" aria-label="Device">
            {DEVICES.map((x) => (
              <button key={x.key} type="button" aria-pressed={device === x.key} onClick={() => setDevice(x.key)}
                title={byDevice.get(x.key) ? `${byDevice.get(x.key)} taps` : `No ${x.name.toLowerCase()} taps here yet`}>
                <x.Icon size={18} weight="bold" aria-hidden="true" /><span>{x.name}</span>
              </button>
            ))}
          </div>
          <div className="ins-layers" role="group" aria-label="Show">
            <button type="button" aria-pressed={layers.heat} onClick={() => setLayers((l) => ({ ...l, heat: !l.heat }))}><i className="sw heat" aria-hidden="true" />Taps</button>
            <button type="button" aria-pressed={layers.dots} onClick={() => setLayers((l) => ({ ...l, dots: !l.dots }))}><i className="sw dot" aria-hidden="true" />Dead taps</button>
          </div>
        </div>
      </div>

      <div className="ins-lens-head">
        <div className="ins-lens-read" aria-live="polite">
          <small>{screenName(app, screen)}</small>
          <h2>{under ? (under.name || 'A spot with no name') : 'Nothing under the loupe'}</h2>
          <p>
            {under
              ? <><b className="num">{under.n}</b> {under.k === 'tap' ? (under.n === 1 ? 'tap' : 'taps') : under.k === 'dead_tap' ? 'taps that did nothing' : 'rapid repeat taps'}
                {under.people ? `, ${plural(under.people, 'person', 'people')}` : ''} in {days} days</>
              : 'Drag the loupe over a button or a ring.'}
            {dayTaps && <> · {dayTaps.date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}: <b className="num">{dayTaps.taps}</b> taps</>}
          </p>
        </div>
        <div className="ins-lens-nav">
          <button type="button" className="ins-ib" onClick={() => step(-1)} disabled={!list.length} aria-label="Previous spot"><CaretLeft size={22} weight="bold" aria-hidden="true" /></button>
          <button type="button" className="ins-ib" onClick={() => step(1)} disabled={!list.length} aria-label="Next spot"><CaretRight size={22} weight="bold" aria-hidden="true" /></button>
        </div>
      </div>

      <div className="ins-map-main">
        <div className="ins-stage-col">
          <Stage app={app} screen={screen} dev={dev} personal={personal} heat={layers.heat ? heat : []}
            spots={layers.dots ? spots : []} onSpot={setOpen} busy={res.loading} lens={lens} setLens={setLens}
            onDay={(d) => setSel((v) => (v == null ? (d > 0 ? 0 : ruler.length - 1) : Math.min(ruler.length - 1, Math.max(0, v + d))))} />
          <Ruler ruler={ruler} sel={sel} setSel={setSel} />
        </div>

        <aside className="ins-map-side">
          {res.error && <Empty title="Click map couldn’t load">{res.error}</Empty>}
          {data && (
            <>
              <p className="ins-callout">
                <b className="num">{(data.taps || 0).toLocaleString()}</b> {data.taps === 1 ? 'tap' : 'taps'} on {dev.name.toLowerCase()} in {days} days
                {dead.length > 0 && <>, <b className="num">{dead.reduce((a, s) => a + s.n, 0)}</b> that did nothing</>}.
              </p>
              {data.targets?.length > 0 && (
                <Module title="Most tapped here">
                  {data.targets.slice(0, 6).map((t) => (
                    <div key={t.target} className="ins-trow"><span>{t.target}</span><b className="num">{t.n}</b></div>
                  ))}
                </Module>
              )}
              {spots.length > 0 && (
                <Module title="Tapped, nothing happened">
                  {spots.slice(0, 8).map((s, i) => {
                    const k = FRICTION[s.kind];
                    return (
                      <button key={i} type="button" className="ins-trow is-btn" onClick={() => setOpen(s)}>
                        <i className={`ins-dot k-${s.kind}`} aria-hidden="true" />
                        <span>{s.target || 'An unnamed spot'}<small>{k.name}, {plural(s.people, 'person', 'people')}</small></span>
                        <b className="num">{s.n}</b>
                      </button>
                    );
                  })}
                </Module>
              )}
              {!data.taps && <p className="ins-quiet">No {dev.name.toLowerCase()} taps with a place on this screen yet. Try another device or a longer period.</p>}
              {personal && <p className="ins-quiet"><EyeSlash size={16} weight="bold" aria-hidden="true" /> {appName(opened || app)} is personal, so its screen is blurred. Only where people tapped shows.</p>}
            </>
          )}
        </aside>
      </div>

      {open && (
        <DetailSheet app="insights" title={open.target || 'An unnamed spot'}
          status={`${FRICTION[open.kind].name} · ${plural(open.n, 'time')} · ${plural(open.people, 'person', 'people')}`}
          onClose={() => setOpen(null)}>
          <Module title="Where">
            <div className="ins-trow"><span>{appName(app)}<small>{screenName(app, screen)}, on a {dev.name.toLowerCase()}</small></span></div>
          </Module>
          {open.who?.some(named) && (
            <Module title="Who">
              <div className="ins-trow"><span>{open.who.map(named).filter(Boolean).join(', ')}</span></div>
            </Module>
          )}
          <Module title="When">
            <MiniHours hours={open.hours || []} />
            {open.last && <p className="ins-quiet">Last time {ago(open.last)}.</p>}
          </Module>
        </DetailSheet>
      )}
    </div>
  );
}

/** The screen as people saw it, with a heat map and dead-tap dots on top. */
function Stage({ app, screen, dev, personal, heat, spots, onSpot, busy, lens, setLens, onDay }) {
  const box = useRef(null);
  const canvas = useRef(null);
  const lensCanvas = useRef(null);
  const drag = useRef(null);
  const [dragging, setDragging] = useState(false);
  const frame = useRef(null);
  const [w, setW] = useState(0);
  // Never a backdrop inside a backdrop: Hive drawn here would otherwise open its own Insights in a loop.
  const src = useMemo(() => (isGhost(window.location.search) ? null : ghostSrc(app, screen)), [app, screen]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { setLoaded(false); }, [src, dev.key]);

  // An app in another site signs in through Hive: answer its hello with a pass made for it, as Hive's own frames do.
  useEffect(() => {
    if (!src || src.startsWith('/')) return undefined; // Hive's own pages are already signed in
    let origin;
    try { origin = new URL(src).origin; } catch { return undefined; }
    const onMessage = async (e) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== origin || e.data?.type !== 'hive:hello') return;
      const { passFor } = await import('./account');
      const pass = await passFor(app).catch(() => null);
      frame.current?.contentWindow?.postMessage(pass ? { type: 'hive:pass', v: 1, pass } : { type: 'hive:signed-out', v: 1 }, origin);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [src, app]);

  const scale = w ? Math.min(1, w / dev.w) : 0;
  const h = Math.round(dev.h * scale);

  // Heat: soft blobs drawn as alpha, then colored by how hot each pixel is.
  useEffect(() => {
    const c = canvas.current;
    if (!c || !w || !h) return;
    const ratio = window.devicePixelRatio || 1;
    c.width = Math.round(w * ratio); c.height = Math.round(h * ratio);
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    if (!heat.length) return;
    const top = Math.max(...heat.map((p) => p.n));
    const r = Math.max(20, Math.min(64, w * 0.1)) * ratio;
    for (const p of heat) {
      const x = (p.x / 100) * c.width, y = (p.y / 100) * c.height;
      const a = 0.18 + 0.82 * Math.sqrt(p.n / top);
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `rgba(0,0,0,${a})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const img = g.getImageData(0, 0, c.width, c.height);
    const px = img.data;
    for (let i = 3; i < px.length; i += 4) {
      const v = px[i];
      if (!v) continue;
      const [cr, cg, cb, ca] = heatColor(v / 255);
      px[i - 3] = cr; px[i - 2] = cg; px[i - 1] = cb; px[i] = ca;
    }
    g.putImageData(img, 0, 0);
    const lc = lensCanvas.current;
    if (lc) { lc.width = c.width; lc.height = c.height; lc.getContext('2d').drawImage(c, 0, 0); }
  }, [heat, w, h]);

  // The loupe follows the hand: press anywhere on the screen and drag. Arrow keys move it, Page up and down change the day.
  const K = 2.2;
  const R = Math.max(46, Math.min(84, w * 0.26));
  const cx = (lens.x / 100) * w, cy = (lens.y / 100) * h;
  const at = (e) => {
    const r = box.current.querySelector('.ins-stage').getBoundingClientRect();
    return { x: Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)), y: Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)) };
  };
  const down = (e) => {
    if (e.target.closest('.ins-spot') || !w) return;
    const p = at(e);
    const inside = Math.hypot((p.x - lens.x) / 100 * w, (p.y - lens.y) / 100 * h) < R * 1.2;
    drag.current = inside ? { dx: lens.x - p.x, dy: lens.y - p.y } : { dx: 0, dy: 0 };
    if (!inside) setLens(p);
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    if (!drag.current) return;
    const p = at(e);
    setLens({ x: Math.min(100, Math.max(0, p.x + drag.current.dx)), y: Math.min(100, Math.max(0, p.y + drag.current.dy)) });
  };
  const up = () => { drag.current = null; setDragging(false); };
  const key = (e) => {
    const st = e.shiftKey ? 12 : 3;
    const m = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
    if (m) { e.preventDefault(); setLens((l) => ({ x: Math.min(100, Math.max(0, l.x + m[0])), y: Math.min(100, Math.max(0, l.y + m[1])) })); }
    else if (e.key === 'PageUp') { e.preventDefault(); onDay(-1); }
    else if (e.key === 'PageDown') { e.preventDefault(); onDay(1); }
  };

  const top = Math.max(1, ...spots.map((s) => s.n));
  return (
    <div className={`ins-stage-wrap is-${dev.key}`} ref={box}>
      <div className={`ins-stage ${busy ? 'is-busy' : ''}`} style={{ height: h || undefined }}
        tabIndex={0} role="application" aria-label="Screen with a loupe. Drag to move the loupe, or use the arrow keys. Page up and page down change the day."
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
        <div className="ins-clip">
        {src && w > 0 ? (
          <div className="ins-ghost" style={{ width: dev.w, height: dev.h, transform: `scale(${scale})` }}>
            <iframe ref={frame} key={`${src}|${dev.key}`} src={src} title={`${appName(app)} as people see it`} tabIndex={-1} aria-hidden="true"
              className={personal ? 'is-blurred' : ''} onLoad={() => setLoaded(true)} loading="lazy" referrerPolicy="no-referrer"
              sandbox="allow-scripts allow-same-origin allow-forms" />
          </div>
        ) : <div className="ins-ghost-none" aria-hidden="true" />}
        {src && !loaded && <div className="ins-ghost-wait" aria-hidden="true">Loading the screen…</div>}
        <canvas ref={canvas} className="ins-heat" style={{ width: w, height: h }} aria-hidden="true" />
        </div>
        {w > 0 && (
          <div className={`ins-lens ${dragging ? 'is-drag' : ''}`} style={{ left: cx - R, top: cy - R, width: R * 2, height: R * 2 }} aria-hidden="true">
            <i className="ins-lens-handle" style={{ width: R, height: Math.max(10, R * 0.2), left: R * 1.78, top: R * 1.78 - Math.max(10, R * 0.2) / 2 }} />
            <div className="ins-lens-glass">
              <div className="ins-lens-in" style={{ width: w, height: h, transform: `translate(${R - cx * K}px, ${R - cy * K}px) scale(${K})` }}>
                {!src && <div className="ins-ghost-none" />}
                {src && <div className="ins-ghost" style={{ width: dev.w, height: dev.h, transform: `scale(${scale})` }}>
                  <iframe key={`lens|${src}|${dev.key}`} src={src} title="" tabIndex={-1} className={personal ? 'is-blurred' : ''} loading="lazy" referrerPolicy="no-referrer"
                    sandbox="allow-scripts allow-same-origin allow-forms" />
                </div>}
                <canvas ref={lensCanvas} className="ins-heat" style={{ width: w, height: h }} />
                {spots.map((s, i) => <i key={i} className={`ins-lens-dot k-${s.kind}`} style={{ left: `${s.x}%`, top: `${s.y}%` }} />)}
              </div>
              <span className="ins-lens-gloss" />
            </div>
          </div>
        )}
        {spots.map((s, i) => (
          <button key={i} type="button" className={`ins-spot k-${s.kind}`}
            style={{ left: `${s.x}%`, top: `${s.y}%`, '--sz': `${14 + Math.round(12 * Math.sqrt(s.n / top))}px` }}
            onClick={() => onSpot(s)} aria-label={`${s.target || 'Unnamed spot'}: ${FRICTION[s.kind].name.toLowerCase()}, ${plural(s.n, 'time')}`}>
            <i aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}

/** A bar for each day of the period. Drag across it to scrub the heat map, or use the buttons. */
function Ruler({ ruler, sel, setSel }) {
  const n = ruler.length;
  const top = Math.max(1, ...ruler.map((d) => d.taps));
  const at = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n)));
  };
  const label = sel == null ? `All ${n} days` : ruler[sel].date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return (
    <div className="ins-ruler">
      <div className="ins-ruler-bars" role="slider" tabIndex={0} aria-label="Day" aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={sel ?? 0}
        aria-valuetext={label}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setSel(at(e)); }}
        onPointerMove={(e) => { if (e.buttons) setSel(at(e)); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') { e.preventDefault(); setSel((v) => Math.max(0, (v ?? n) - 1)); }
          else if (e.key === 'ArrowRight') { e.preventDefault(); setSel((v) => Math.min(n - 1, (v ?? -1) + 1)); }
          else if (e.key === 'Escape') setSel(null);
        }}>
        {ruler.map((d, i) => <span key={d.day} className={sel === i ? 'is-sel' : sel == null ? 'is-all' : ''} style={{ height: `${Math.max(6, (d.taps / top) * 100)}%` }} />)}
        {sel != null && <i className="ins-needle" style={{ left: `${((sel + 0.5) / n) * 100}%` }} />}
      </div>
      <div className="ins-ruler-btns">
        <button type="button" className="ins-pill" onClick={() => setSel((v) => Math.max(0, (v ?? n) - 1))} disabled={sel === 0} aria-label="Previous day"><CaretLeft size={18} weight="bold" aria-hidden="true" />Day</button>
        <button type="button" className="ins-pill is-main" onClick={() => setSel(null)} aria-label={sel == null ? `All ${n} days` : `${label}. Show all ${n} days`}>{label}</button>
        <button type="button" className="ins-pill" onClick={() => setSel((v) => Math.min(n - 1, (v ?? -1) + 1))} disabled={sel === n - 1} aria-label="Next day">Day<CaretRight size={18} weight="bold" aria-hidden="true" /></button>
      </div>
    </div>
  );
}

function MiniHours({ hours }) {
  const by = new Array(24).fill(0);
  hours.forEach((h) => { if (h >= 0 && h < 24) by[h] += 1; });
  const top = Math.max(1, ...by);
  return (
    <div>
      <div className="ins-strip small" role="img" aria-label={by.map((n, h) => (n ? `${hourName(h)}: ${n}` : null)).filter(Boolean).join(', ') || 'No times'}>
        {by.map((n, h) => <span key={h} style={{ '--a': n / top }} />)}
      </div>
      <div className="ins-strip-axis" aria-hidden="true"><span>12 AM</span><span>6 AM</span><span>Noon</span><span>6 PM</span><span>11 PM</span></div>
    </div>
  );
}

/* --------------------------------------------------------------- screens -- */

const COVER = {
  reporting: { Icon: CheckCircle, note: (r) => `${r.events.toLocaleString()} actions${r.people > 1 ? `, ${r.people} people` : ''}` },
  quiet: { Icon: WarningCircle, note: (r, days) => (r.native || !r.hasUrl ? `Nothing in ${days} days` : `Nothing in ${days} days. Check its tracking snippet.`) },
  'left-out': { Icon: MinusCircle, note: (r) => `Left out on purpose: ${r.noTrack}` },
  unknown: { Icon: Question, note: (r) => `${r.events.toLocaleString()} actions, but it isn’t in Hive’s app list` },
};

/** Which apps report. Built from Hive's app list, so a newly added app appears here by itself. */
function Coverage({ rows, days, owner }) {
  const gaps = rows.filter((r) => r.state === 'quiet' || r.state === 'unknown').length;
  const live = rows.filter((r) => r.state === 'reporting').length;
  return (
    <details className="ins-cover hs-card">
      <summary><b>Coverage</b> <span className={gaps ? 'has-gaps' : undefined}>{live} of {rows.filter((r) => r.state !== 'left-out' && r.state !== 'unknown').length} apps reporting{gaps ? `, ${gaps} to check` : ''}</span></summary>
      <ul>
        {rows.map((r) => {
          const c = COVER[r.state];
          return (
            <li key={r.id} className={`is-${r.state}`}>
              <c.Icon weight="bold" aria-hidden="true" />
              <span><b>{r.name}</b><small>{c.note(r, days)}</small></span>
            </li>
          );
        })}
      </ul>
      {!owner && <p className="ins-quiet">You see only your own use, so an app can look quiet here when it is just you.</p>}
    </details>
  );
}

function Bars({ items, value, label, detail, empty }) {
  if (!items.length) return <p className="ins-quiet">{empty}</p>;
  const top = Math.max(1, ...items.map(value));
  return (
    <ul className="ins-bars">
      {items.map((x, i) => (
        <li key={i} style={{ '--w': `${(value(x) / top) * 100}%` }}>
          <span className="ins-label"><b>{label(x)}</b><small>{detail(x)}</small></span>
          <span className="num">{value(x).toLocaleString()}</span>
        </li>
      ))}
    </ul>
  );
}

function Screens({ d, days, owner, people, person, rows }) {
  const who = !owner ? 'You' : person ? people.find((p) => p.id === person)?.name || 'They' : plural(d.totals.people, 'person', 'people');
  return (
    <div className="ins-cols">
      <p className="ins-lede">
        <b>{who}</b> made <b className="num">{d.totals.sessions}</b> visits, opened <b className="num">{d.totals.screens}</b> screens and tapped <b className="num">{d.totals.taps}</b> times in the last {days} days.
      </p>
      <Module title="Most used screens">
        <Bars items={d.screens} value={(s) => s.views} label={(s) => screenName(s.app, s.screen)}
          detail={(s) => `${appName(s.app)}${s.avg_ms ? `, ${secs(s.avg_ms)} on average` : ''}`} empty="No screens opened yet." />
      </Module>
      <Module title="Most tapped">
        <Bars items={d.taps} value={(t) => t.n} label={(t) => t.target} detail={(t) => `${appName(t.app)}, ${screenName(t.app, t.screen)}`}
          empty="No named buttons yet. Apps add names with data-track." />
      </Module>
      <Module title="Stopped being used">
        {d.faded.length ? (
          <ul className="ins-plain">
            {d.faded.map((f, i) => <li key={i}><b>{f.target}</b><small>{appName(f.app)}, {screenName(f.app, f.screen)}, tapped {f.before} times before</small></li>)}
          </ul>
        ) : <p className="ins-quiet">Everything tapped before was tapped again in this period.</p>}
      </Module>
      <Module title="Slow to open">
        {d.slow.length ? (
          <ul className="ins-plain">
            {d.slow.map((s, i) => <li key={i}><b className="num">{secs(s.avg_ms)}</b><small>{appName(s.app)}, {screenName(s.app, s.screen)}, {s.n} opens</small></li>)}
          </ul>
        ) : <p className="ins-quiet">Nothing slow to report.</p>}
      </Module>
      <div className="ins-wide"><Coverage rows={rows} days={days} owner={owner} /></div>
    </div>
  );
}

/* ----------------------------------------------------------------- paths -- */

function Paths({ d }) {
  const topPath = Math.max(1, ...d.paths.map((p) => p.n));
  return (
    <div className="ins-cols">
      <Module title="Common paths">
        {d.paths.length ? (
          <ol className="ins-flow">
            {d.paths.map((p, i) => (
              <li key={i} style={{ '--w': `${(p.n / topPath) * 100}%` }}>
                <span className="ins-step">{screenName(p.app, p.from)}</span>
                <ArrowRight weight="bold" aria-label="then" />
                <span className="ins-step">{screenName(p.app, p.to)}</span>
                <b className="num">{p.n}</b>
                <small>{appName(p.app)}</small>
              </li>
            ))}
          </ol>
        ) : <p className="ins-quiet">Not enough moving around yet.</p>}
      </Module>

      <Module title="Forms">
        {d.forms.length ? (
          <ul className="ins-forms">
            {d.forms.map((f, i) => {
              const pct = f.started ? Math.round((f.submitted / f.started) * 100) : 0;
              return (
                <li key={i}>
                  <span className="ins-label"><b>{f.target}</b><small>{appName(f.app)}, {screenName(f.app, f.screen)}</small></span>
                  <span className="ins-funnel" role="img" aria-label={`Opened ${f.started}, finished ${f.submitted}, left half done ${f.abandoned}`}>
                    <i style={{ flexGrow: f.submitted }} /><i className="left" style={{ flexGrow: f.abandoned }} />
                  </span>
                  <span className="ins-funnel-key"><span>{f.submitted} finished</span><span>{f.abandoned} left half done</span><b className="num">{pct}%</b></span>
                </li>
              );
            })}
          </ul>
        ) : <p className="ins-quiet">No forms filled in yet.</p>}
      </Module>

      <div className="ins-wide"><Hours hours={d.hours} /></div>
      {d.devices.length > 0 && (
        <p className="ins-foot ins-wide"><Devices weight="bold" aria-hidden="true" /> {d.devices.map((x) => `${x.sessions} on ${x.device === 'screen' ? 'the household screen' : `a ${x.device}`}`).join(', ')}.</p>
      )}
    </div>
  );
}

/** Activity by hour of day, as a strip of 24 cells, with the busiest hour named. */
function Hours({ hours }) {
  const by = new Map(hours.map((h) => [h.hour, h.n]));
  const top = Math.max(1, ...hours.map((h) => h.n));
  const peak = hours.reduce((a, h) => (h.n > (a?.n || 0) ? h : a), null);
  return (
    <Module title="When">
      <div className="ins-hours">
        {peak && <p className="ins-peak">Busiest around <b>{hourName(peak.hour)}</b></p>}
        <div className="ins-strip">
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} title={`${hourName(h)}: ${by.get(h) || 0}`} style={{ '--a': (by.get(h) || 0) / top }} />
          ))}
        </div>
        <div className="ins-strip-axis" aria-hidden="true"><span>12 AM</span><span>6 AM</span><span>Noon</span><span>6 PM</span><span>11 PM</span></div>
      </div>
    </Module>
  );
}

/* -------------------------------------------------------------- friction -- */

function Friction({ d, app, days, person, asked, onAsk, openMap }) {
  const friction = d.friction.filter((f) => f.kind !== 'form' || f.detail === 'abandoned');
  return (
    <div className="ins-cols">
      <Module title="Getting in the way">
        {friction.length ? (
          <ol className="ins-rank">
            {friction.map((f, i) => {
              const k = FRICTION[f.kind] || FRICTION.error;
              const mappable = f.kind === 'dead_tap' || f.kind === 'rage_tap';
              const body = (
                <>
                  <span className={`ins-kind k-${f.kind}`}><k.Icon weight="bold" aria-hidden="true" />{k.name}</span>
                  <span className="ins-where"><b>{f.target || screenName(f.app, f.screen)}</b><small>{appName(f.app)}{f.target ? `, ${screenName(f.app, f.screen)}` : ''}</small></span>
                  <span className="ins-n num">{f.n}<small>{f.people > 1 ? `${f.people} people` : ''}</small></span>
                </>
              );
              return <li key={i}>{mappable ? <button type="button" onClick={() => openMap(f.app)} aria-label={`${k.name}: ${f.target || ''}. Show on the click map`}>{body}</button> : <div>{body}</div>}</li>;
            })}
          </ol>
        ) : <p className="ins-quiet">Nothing got in anyone&rsquo;s way in this period.</p>}
      </Module>
      <ClaudeRead d={d} app={app} days={days} person={person} asked={asked} onAsk={onAsk} />
    </div>
  );
}

const IGNORED = 'hive.insights.ignored';
const readIgnored = () => { try { return new Set(JSON.parse(localStorage.getItem(IGNORED) || '[]')); } catch { return new Set(); } };

/** Claude's plain read of the friction, with Make it a ticket and Ignore on each. */
function ClaudeRead({ d, app, days, person, asked, onAsk }) {
  const [res, setRes] = useState(null);
  const [ignored, setIgnored] = useState(readIgnored);
  const [ticket, setTicket] = useState({}); // key → 'sending' | { ok, error }
  const { user } = useHiveUser();
  const has = d.friction.length || d.forms.length || d.faded.length;

  const explain = () => {
    setRes({ loading: true });
    loadRead({ app, days, person }).then((r) => setRes({ loading: false, reads: r.ok ? r.data?.reads || [] : [], failed: !r.ok }));
  };
  // Read once per filter, as soon as there is something to read.
  useEffect(() => { if (has) explain(); else setRes(null); }, [app, days, person]); // eslint-disable-line react-hooks/exhaustive-deps

  const ignore = (r) => {
    const next = new Set(ignored); next.add(ignoreKey(r));
    setIgnored(next);
    try { localStorage.setItem(IGNORED, JSON.stringify([...next].slice(-200))); } catch { /* private mode */ }
  };
  const make = async (r) => {
    const key = ignoreKey(r);
    if (!user?.email) { setTicket((t) => ({ ...t, [key]: { error: 'Sign in to Hive to make a ticket.' } })); return; }
    setTicket((t) => ({ ...t, [key]: 'sending' }));
    const out = await fileTicket(r, { days, email: user.email, name: user.name });
    setTicket((t) => ({ ...t, [key]: out }));
  };

  const list = [...(asked?.reads || []).map((r) => ({ ...r, asked: true })), ...(res?.reads || [])].filter((r) => !ignored.has(ignoreKey(r)));
  const loading = res?.loading || asked?.loading;
  return (
    <section className="ins-read" aria-labelledby="ins-read-h" aria-busy={loading || undefined}>
      <header>
        <h2 id="ins-read-h"><Sparkle size={18} weight="fill" aria-hidden="true" /> Claude&rsquo;s read</h2>
        <button type="button" className="hs-btn quiet" onClick={explain} disabled={loading || !has} title={!has ? 'Nothing got in the way in this period' : undefined}>
          {res?.reads ? 'Read again' : 'Explain this friction'}
        </button>
      </header>
      {asked?.question && <p className="ins-asked">You asked: &ldquo;{asked.question}&rdquo;</p>}
      {loading && <p className="ins-quiet ins-thinking">Reading the counts…</p>}
      {!loading && (res?.failed || asked?.failed) && <p className="ins-quiet">Claude couldn&rsquo;t read this just now. Try again in a moment.</p>}
      {!loading && !list.length && (res?.reads || asked?.reads) && !(res?.failed || asked?.failed) && (
        <p className="ins-quiet">{has ? 'Nothing here stands out enough to act on.' : 'Nothing got in the way, so there is nothing to read.'}</p>
      )}
      {!loading && !has && !asked && <p className="ins-quiet">Nothing got in the way in this period. Ask a question below if you want a read anyway.</p>}
      <ul className="ins-reads">
        {list.map((r) => {
          const key = ignoreKey(r);
          const t = ticket[key];
          const k = FRICTION[r.kind] || FRICTION.other;
          return (
            <li key={key} className="hs-card">
              <span className={`ins-kind k-${r.kind}`}><k.Icon weight="bold" aria-hidden="true" />{r.asked ? 'Your question' : k.name}{r.app ? ` · ${appName(r.app)}` : ''}</span>
              <h3>{r.title}</h3>
              <p>{r.read}</p>
              {r.fix && <p className="ins-fix"><b>Try:</b> {r.fix}</p>}
              <div className="ins-read-actions">
                {t && t !== 'sending' && t.ok ? (
                  <span className="ins-made"><CheckCircle size={18} weight="fill" aria-hidden="true" /> Ticket made. It shows in Brain.</span>
                ) : (
                  <button type="button" className="hs-btn" onClick={() => make(r)} disabled={t === 'sending'}>
                    <Ticket size={18} weight="bold" aria-hidden="true" />{t === 'sending' ? 'Making it…' : 'Make it a ticket'}
                  </button>
                )}
                {!(t && t.ok) && <button type="button" className="hs-btn quiet" onClick={() => ignore(r)}>Ignore</button>}
              </div>
              {t?.error && <p className="ins-err" role="alert">{t.error}</p>}
            </li>
          );
        })}
      </ul>
      {!asked && has > 0 && (
        <button type="button" className="ins-suggest" onClick={() => onAsk('Why do people leave forms half done?')}>Why do people leave forms half done?</button>
      )}
    </section>
  );
}

