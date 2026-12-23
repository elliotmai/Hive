import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowSquareOut, ArrowsClockwise, Plus, Sliders, Trash, X } from '@phosphor-icons/react';
import '@/styles/auctions.css';
import { AppShell, ShellButton, ASK_EVENT } from './shell';
import { callApi } from '@/data/api';
import { CONDITIONS, SITES, SITE_IDS, WITHIN, clock, beltPos, hoursLeft, left, money, packBelt, passes } from './auctionsModel';

/**
 * Auction Watch: lots from auction sites that fit what you described, riding a belt toward the gavel.
 * Each lot is a cardboard box (name, price, place); tap it and its shipping label peels off to show the
 * rest (condition, specs, why it fits, the listing link); "Put it back" sticks it on again. Filters are
 * per site. Everything is yours alone (netlify/functions/auctions.mjs) and Hive never bids.
 * The whole view sits in [data-private] (Hive.jsx).
 */
const CACHE_KEY = 'hive.auctions.cache';
const cacheRead = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { return null; } };
const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const BOX_W = 168;
const BOX_H = 104;
const ROW_H = BOX_H + 10;

export function Auctions({ onHome, signedIn }) {
  const [state, setState] = useState(() => { const c = cacheRead(); return c ? { loading: true, ...c } : { loading: true }; });
  const [now, setNow] = useState(() => Date.now());
  const [note, setNote] = useState(null);
  const [adding, setAdding] = useState(false);
  const [want, setWant] = useState('');
  const [filters, setFilters] = useState({});
  const [peeled, setPeeled] = useState(null);
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  const load = useCallback(async () => {
    const r = await callApi('/api/auctions');
    if (!live.current) return;
    if (r.ok) {
      const { watches, lots, scan, places = [] } = r.data;
      setState({ loading: false, watches, lots, scan, places });
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ watches, lots, scan, places })); } catch { /* storage may be blocked */ }
    } else setState((s) => ({ ...s, loading: false, error: r.data?.error || 'Auction Watch couldn’t load. Try again.' }));
  }, []);
  useEffect(() => { if (signedIn) load(); }, [signedIn, load]);

  const send = useCallback(async (method, body, done) => {
    const r = await callApi('/api/auctions', { method, body });
    if (!live.current) return false;
    if (r.ok) { if (done) setNote(done); await load(); return true; }
    setNote(r.data?.error || 'Couldn’t save that. Try again.');
    return false;
  }, [load]);

  const watches = useMemo(() => (state.watches || []).filter((w) => !w.archived), [state.watches]);
  const lots = useMemo(() => state.lots || [], [state.lots]);
  const shown = useMemo(() => lots.filter((l) => passes(l, filters, now) && hoursLeft(l, now) > 0).sort((a, b) => hoursLeft(a, now) - hoursLeft(b, now)), [lots, filters, now]);
  const wantOf = useMemo(() => Object.fromEntries(watches.map((w) => [w.id, w.want])), [watches]);
  const next = shown[0];

  // The belt is as wide as its box count asks, never narrower than the screen.
  const [beltW, setBeltW] = useState(640);
  const beltEl = useRef(null);
  useLayoutEffect(() => {
    const w = beltEl.current?.parentElement?.clientWidth || 640;
    setBeltW(Math.max(w, Math.min(1150, Math.max(640, shown.length * 150))));
  }, [shown.length]);
  const pack = useMemo(() => packBelt(shown, beltW, { box: BOX_W, now }), [shown, beltW, now]);

  const look = async () => {
    setBusy(true);
    const r = await callApi('/api/auctions/scan', { method: 'POST', body: {} });
    if (!live.current) return;
    setBusy(false);
    if (!r.ok) setNote(r.data?.error || 'Couldn’t start a look. Try again.');
    else if (r.data.busy) setNote('Hive is already looking. Give it a minute.');
    else { setNote('Looking now. New fits show up here and on your phone.'); setTimeout(() => live.current && load(), 20000); }
  };
  const add = async (text) => {
    const w = (text ?? want).trim();
    if (!w) return;
    if (await send('POST', { what: 'watch', want: w, sites: [] }, `Watching for “${w}”. Hive looks every 15 minutes.`)) { setWant(''); setAdding(false); }
  };
  // Your site filters are saved on every watch, so phone alerts only fire for lots you would allow.
  const filtersRef = useRef({});
  filtersRef.current = filters;
  const saveTimer = useRef(null);
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !watches.length) return;
    seeded.current = true;
    const first = watches.find((w) => w.filters && Object.keys(w.filters).length);
    if (first) setFilters(first.filters);
  }, [watches]);
  useEffect(() => () => clearTimeout(saveTimer.current), []);
  const saveFilters = (next) => {
    setFilters(next);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const ws = (state.watches || []).filter((w) => !w.archived);
      const rs = await Promise.all(ws.map((w) => callApi('/api/auctions', { method: 'PATCH', body: { what: 'watch', id: w.id, filters: next } })));
      if (live.current && rs.some((r) => !r.ok)) setNote('Couldn’t save your filters for alerts. Try again.');
    }, 700);
  };
  const setFilter = (site, patch) => saveFilters({ ...filtersRef.current, [site]: { ...(filtersRef.current[site] || {}), ...patch } });
  const ask = (text) => {
    if (/^\s*(watch|look|find|keep)\b/i.test(text) || text.length < 90) add(text.replace(/^\s*(watch(ing)? for|look for|find)\s+/i, ''));
    else window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: { app: 'auctions', text } }));
  };

  const empty = !state.loading && !watches.length;
  return (
    <div className="au">
      <AppShell app="auctions" onHome={onHome}
        actions={watches.length ? <ShellButton icon={ArrowsClockwise} label="Look now" onClick={look} disabled={busy} why="Looking already" /> : undefined}
        ask={{ placeholder: 'Tell Hive what to watch for', onAsk: ask }}
        fab={{ icon: Plus, label: 'Watch for something', onClick: () => setAdding(true) }}>
        <div className="au-page">
          {note && <p className="au-note" role="status">{note}<button type="button" onClick={() => setNote(null)} aria-label="Dismiss"><X size={16} weight="bold" aria-hidden="true" /></button></p>}
          {state.error && <p className="au-note is-bad" role="alert">{state.error}</p>}

          {empty && (
            <section className="au-empty">
              <h2>Say what you’re hunting for</h2>
              <p>Describe it the way you’d tell a friend, like “a small touchscreen for an ESP32 project”. Hive checks auction sites every 15 minutes, judges each lot by what it is, and pings your phone when one fits. It never bids.</p>
              <button type="button" className="au-go" onClick={() => setAdding(true)}><Plus size={18} weight="bold" aria-hidden="true" />Watch for something</button>
            </section>
          )}

          {!empty && (
            <>
              <section className="au-hero" aria-label="Next to close">
                {next ? (
                  <button type="button" className="au-ticket" onClick={(e) => setPeeled({ lot: next, from: e.currentTarget })}>
                    <span className="au-ticket-k">Next to hit the gavel</span>
                    <span className="au-ticket-t">{next.title}</span>
                    <span className="au-ticket-c" aria-live="off">{clock(hoursLeft(next, now))}</span>
                    <span className="au-ticket-m">{SITES[next.site]?.name} · {next.place || 'place not shown'}</span>
                  </button>
                ) : (
                  <p className="au-quiet">{state.loading ? 'Loading your belt…' : 'Nothing fits right now. Hive keeps looking every 15 minutes and will ping you.'}</p>
                )}
              </section>

              <section className="au-beltwrap" aria-label="Lots closing soonest">
                <div className="au-scroll">
                  <div className="au-belt" ref={beltEl} style={{ width: beltW, height: pack.rows * ROW_H + 34 }}>
                    <div className="au-rail" aria-hidden="true">{[[0, 'Gavel'], [1, '1h'], [6, '6h'], [24, '24h'], [72, '3d']].map(([h, t]) => <span key={t} style={{ left: 8 + beltPos(h) * Math.max(0, beltW - BOX_W - 16) }}>{t}</span>)}</div>
                    {shown.map((l) => {
                      const p = pack.byId[l.id];
                      return (
                        <button key={l.id} type="button" className={`au-box site-${l.site}${hoursLeft(l, now) < 1 ? ' is-hot' : ''}`} data-id={l.id}
                          style={{ left: p.x, top: 30 + p.row * ROW_H, '--site': SITES[l.site]?.color }}
                          onClick={(e) => setPeeled({ lot: l, from: e.currentTarget.querySelector('.au-sticker') })} aria-label={`${l.title}, ${money(l.price)}, ${l.place || 'place not shown'}. Open its shipping label.`}>
                          <span className="au-tape" aria-hidden="true" />
                          <span className="au-sticker">
                            <span className="au-bt">{l.title}</span>
                            <span className="au-bp">{money(l.price)}<small> {l.price_kind === 'bid' ? 'bid' : 'retail'}</small></span>
                            <span className="au-bl">{l.place || 'Place not shown'}</span>
                          </span>
                          <span className="au-bc">{left(hoursLeft(l, now))}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              <section className="au-sites" aria-label="Sites and filters">
                {SITE_IDS.map((id) => <SiteCard key={id} id={id} f={filters[id] || {}} onChange={(p) => setFilter(id, p)} onClear={() => saveFilters({ ...filtersRef.current, [id]: {} })} places={(state.places || []).filter((p) => p.site === id)}
                  count={lots.filter((l) => l.site === id).length} shown={shown.filter((l) => l.site === id).length} />)}
              </section>

              <section className="au-watches" aria-label="Your watches">
                <h2 className="au-h">What you’re watching for</h2>
                <ul>
                  {watches.map((w) => (
                    <li key={w.id}>
                      <span className="au-w-t">{w.want}</span>
                      <label className="au-switch"><input type="checkbox" checked={w.watch} onChange={(e) => send('PATCH', { what: 'watch', id: w.id, watch: e.target.checked })} /><span>{w.watch ? 'Looking' : 'Paused'}</span></label>
                      <button type="button" className="au-ib" aria-label={`Stop watching for ${w.want}`} onClick={() => { if (window.confirm(`Stop watching for “${w.want}”?`)) send('DELETE', { what: 'watch', id: w.id }, 'Stopped.'); }}><Trash size={18} aria-hidden="true" /></button>
                    </li>
                  ))}
                </ul>
                {state.scan && <p className="au-quiet au-foot">Last look {state.scan.finished_at ? new Date(state.scan.finished_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'still going'}. Hive only looks: it never bids or buys.</p>}
              </section>
            </>
          )}
        </div>

        {adding && (
          <div className="au-modal" role="dialog" aria-modal="true" aria-label="Watch for something" onClick={(e) => { if (e.target === e.currentTarget) setAdding(false); }}>
            <form className="au-form" onSubmit={(e) => { e.preventDefault(); add(); }}>
              <label htmlFor="au-want">What do you want?</label>
              <textarea id="au-want" value={want} onChange={(e) => setWant(e.target.value)} rows={3} maxLength={300} autoFocus placeholder="A small touchscreen for an ESP32 project" />
              <p className="au-quiet">Plain words are fine. Hive judges lots by meaning, not just matching words.</p>
              <div className="au-form-b"><button type="button" className="au-quietbtn" onClick={() => setAdding(false)}>Cancel</button><button type="submit" className="au-go" disabled={!want.trim()}>Start watching</button></div>
            </form>
          </div>
        )}
        {peeled && <Label lot={peeled.lot} from={peeled.from} now={now} watch={wantOf[peeled.lot.watch_id]} onClose={() => setPeeled(null)}
          onDismiss={async () => { setPeeled(null); await send('PATCH', { what: 'lot', id: peeled.lot.id, dismissed: true }, 'Hidden. Hive won’t show it again.'); }} />}
      </AppShell>
    </div>
  );
}

function SiteCard({ id, f, onChange, onClear, count, shown, places = [] }) {
  const s = SITES[id];
  const [open, setOpen] = useState(false);
  const equip = s.price === 'bid';
  const active = Object.values(f).some((v) => (Array.isArray(v) ? v.length : v));
  return (
    <div className={`au-site${s.ready ? '' : ' is-soon'}`} style={{ '--site': s.color }}>
      <button type="button" className="au-site-h" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="au-dot" aria-hidden="true" />
        <span className="au-site-n">{s.name}</span>
        <span className="au-site-c">{s.ready ? `${shown} of ${count}` : s.blocked ? 'Can’t be read' : 'Reader coming'}</span>
        <Sliders size={18} weight={active ? 'fill' : 'bold'} aria-hidden="true" />
      </button>
      {open && (
        <div className="au-filters">
          {!s.ready && <p className="au-quiet">{s.blocked ? `${s.name} blocks automated reading, so Hive can’t watch it. Open its site yourself for now.` : `Hive can’t read ${s.name} yet. Your filters are kept for when it can.`}</p>}
          {!equip && (
            <fieldset><legend>Condition</legend>
              {CONDITIONS.map((c) => (
                <label key={c} className="au-chip"><input type="checkbox" checked={!!f.cond?.includes(c)} onChange={(e) => onChange({ cond: e.target.checked ? [...(f.cond || []), c] : (f.cond || []).filter((x) => x !== c) })} /><span>{c}</span></label>
              ))}
            </fieldset>
          )}
          <fieldset><legend>Closes within</legend>
            {WITHIN.map(([h, label]) => <label key={h} className="au-chip"><input type="radio" name={`w-${id}`} checked={(f.within || 0) === h} onChange={() => onChange({ within: h })} /><span>{label}</span></label>)}
          </fieldset>
          <fieldset className="au-places"><legend>Locations{f.places?.length ? ` (${f.places.length} allowed)` : ' (any)'}</legend>
            {places.length ? places.map((p) => (
              <label key={p.place} className="au-chip"><input type="checkbox" checked={!!f.places?.includes(p.place)} onChange={(e) => onChange({ places: e.target.checked ? [...(f.places || []), p.place] : (f.places || []).filter((x) => x !== p.place) })} /><span>{p.place}<small> {p.n}</small></span></label>
            )) : <p className="au-quiet">{s.ready ? 'No locations yet. They appear after Hive’s first look.' : 'Locations appear once Hive can read this site.'}</p>}
          </fieldset>
          <div className="au-fields">
            <label>Top price ($)<input inputMode="numeric" value={f.price || ''} onChange={(e) => onChange({ price: e.target.value.replace(/\D/g, '') })} placeholder="150" /></label>
            {equip && <label>Top hours of use<input inputMode="numeric" value={f.hours || ''} onChange={(e) => onChange({ hours: e.target.value.replace(/\D/g, '') })} placeholder="2000" /></label>}
          </div>
          {active && <button type="button" className="au-quietbtn" onClick={onClear}>Clear {s.name} filters</button>}
        </div>
      )}
    </div>
  );
}

/** The shipping label: pulled off the box (from its sticker), turned to read, and stuck back on. */
function Label({ lot, from, now, watch, onClose, onDismiss }) {
  const el = useRef(null);
  const anim = useRef(null);
  const closing = useRef(false);
  const s = SITES[lot.site];

  useLayoutEffect(() => {
    const node = el.current;
    if (!node || !from) return undefined;
    const a = from.getBoundingClientRect();
    const b = node.getBoundingClientRect();
    const dx = a.left + a.width / 2 - (b.left + b.width / 2);
    const dy = a.top + a.height / 2 - (b.top + b.height / 2);
    const sc = Math.min(1, a.width / b.width);
    const at = (x, y, k, r, rx, sh) => ({ transform: `translate(${x}px, ${y}px) scale(${k}) rotate(${r}deg) rotateX(${rx}deg)`, boxShadow: `0 ${sh}px ${sh * 2}px rgba(20,18,16,${Math.min(0.4, sh / 60)})` });
    // With "reduce motion" on (Windows turns it on when animation effects are off) the label still comes
    // off the box, just gently: a short slide and grow, no flip or tilt.
    if (reduced()) {
      anim.current = node.animate([{ ...at(dx, dy, sc, 0, 0, 1), offset: 0 }, { ...at(0, 0, 1, 0, 0, 24), offset: 1 }], { duration: 500, easing: 'ease-out', fill: 'both' });
      return () => anim.current?.cancel();
    }
    anim.current = node.animate([
      { ...at(dx, dy, sc, 0, 0, 1), offset: 0, easing: 'cubic-bezier(.3,0,.6,1)' },
      { ...at(dx + 4, dy - 14, sc * 1.06, -5, 38, 10), offset: 0.3, easing: 'cubic-bezier(.4,0,.2,1)' },
      { ...at(dx * 0.35, dy * 0.35 - 30, 0.7, 3, 14, 22), offset: 0.65, easing: 'cubic-bezier(.4,0,.2,1)' },
      { ...at(0, 0, 1, 0, 0, 24), offset: 1 },
    ], { duration: 1200, fill: 'both' });
    return () => anim.current?.cancel();
  }, [from]);

  const putBack = () => {
    if (closing.current) return;
    closing.current = true;
    const a = anim.current;
    if (!a) { onClose(); return; }
    a.onfinish = onClose;
    a.updatePlaybackRate(1.5);
    a.reverse();
  };
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); putBack(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const h = hoursLeft(lot, now);
  const rows = [['Condition', lot.cond], ['Location', lot.place], ['Closes', h === null ? null : `${left(h)} (${new Date(lot.closes_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })})`], ...(lot.specs || []).map((x) => ['Spec', x])].filter((r) => r[1]);
  return (
    <div className="au-scrim" onClick={(e) => { if (e.target === e.currentTarget) putBack(); }}>
      <article ref={el} className="au-label" role="dialog" aria-modal="true" aria-label="Shipping label" style={{ '--site': s?.color }} tabIndex={-1}>
        <header><span className="au-lsite">{s?.name}</span><span className="au-lclock">{left(h)}</span></header>
        <h2>{lot.title}</h2>
        <p className="au-lprice">{money(lot.price)}<small> {lot.price_kind === 'bid' ? 'current bid' : 'retail price. The current bid isn’t shown by Nellis.'}</small></p>
        <dl>{rows.map(([k, v], i) => <div key={`${k}${i}`}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <p className="au-why"><b>Why it fits</b>{lot.why}{watch ? <small> For “{watch}”</small> : null}</p>
        <div className="au-lact">
          {lot.url && <a className="au-go" href={lot.url} target="_blank" rel="noopener noreferrer"><ArrowSquareOut size={18} weight="bold" aria-hidden="true" />Open the listing</a>}
          <button type="button" className="au-quietbtn" onClick={putBack}>Put it back</button>
          <button type="button" className="au-quietbtn" onClick={onDismiss}>Not interested</button>
        </div>
      </article>
    </div>
  );
}
