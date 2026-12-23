import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppleLogo, ArrowClockwise, ArrowsClockwise, ArrowsDownUp, CaretDown, CaretLeft, CaretRight, Check, EnvelopeSimple, Hourglass, PiggyBank, Plus, Scissors, ShieldCheck,
  Trash, TrendUp, Warning, X,
} from '@phosphor-icons/react';
import '@/styles/finances.css';
import { idToken } from './account';
import { CADENCE, byMonthly, groupFindings, monthly, money, runway, sumIdeas } from './financesModel';
import { AppShell, DetailSheet, Module, Row, ShellButton } from './shell';

/**
 * Finances: personal, built into Hive. Each person sees only their own
 * (netlify/functions/finances.mjs runs everything as them). Its first section
 * reads their own email accounts for recurring charges and ways to save; more
 * sections join the tabs later.
 *
 * The whole view sits in [data-private] (Hive.jsx), so usage tracking never
 * names what's tapped here.
 */
const TABS = [
  { id: 'recurring', name: 'Recurring' },
  { id: 'save', name: 'Save money' },
  { id: 'accounts', name: 'Email accounts' },
];

async function api(path, { method = 'GET', body } = {}) {
  const token = await idToken();
  if (!token) return { ok: false, status: 401, data: { error: 'Sign in to Hive first.' } };
  try {
    const res = await fetch(`/api/finances${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
  } catch {
    return { ok: false, status: 0, data: { error: 'Can’t reach Hive right now.' } };
  }
}

/** What Google's round trip left in the address (?finances=…), read once and cleared. */
function takeReturn() {
  const q = new URLSearchParams(window.location.search);
  const how = q.get('finances');
  if (!how) return null;
  const out = { how, why: q.get('why'), code: q.get('fcode'), state: q.get('fstate') };
  ['finances', 'why', 'fcode', 'fstate'].forEach((k) => q.delete(k));
  const rest = q.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`);
  return out;
}
const RETURN = typeof window !== 'undefined' ? takeReturn() : null;

const when = (iso) => {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
};
const ago = (iso) => {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} minutes ago`;
  const h = Math.round(mins / 60);
  if (h < 36) return `${h} hour${h === 1 ? '' : 's'} ago`;
  return when(iso);
};

export function Finances({ onHome, signedIn }) {
  const [tab, setTab] = useState('recurring');
  const [state, setState] = useState({ loading: true });
  const [note, setNote] = useState(() => (RETURN?.how === 'canceled' ? { ok: false, text: 'Nothing connected: Google’s screen was closed.' }
    : RETURN?.how === 'error' ? { ok: false, text: RETURN.why || 'Couldn’t connect that account. Try again.' } : null));
  const [busy, setBusy] = useState(null);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  const load = useCallback(async () => {
    const r = await api('');
    if (!live.current) return;
    setState(r.ok ? { loading: false, ...r.data } : { loading: false, error: r.data?.error || 'Finances couldn’t load. Try again.' });
  }, []);
  useEffect(() => { if (signedIn) load(); }, [signedIn, load]);

  // Back from Google: keep the account, with this person's own session.
  const finishing = useRef(RETURN?.how === 'finish' ? RETURN : null);
  useEffect(() => {
    const r = finishing.current;
    if (!signedIn || !r) return;
    finishing.current = null;
    api('/finish', { method: 'POST', body: { code: r.code, state: r.state } }).then((res) => {
      if (!live.current) return;
      setNote(res.ok ? { ok: true, text: `${res.data.email} is connected. Finances is reading it now.` } : { ok: false, text: res.data?.error || 'Couldn’t connect that account. Try again.' });
      load();
    });
  }, [signedIn, load]);

  const scanning = state.last?.status === 'running';
  // While a scan runs, look again every few seconds.
  useEffect(() => {
    if (!scanning) return undefined;
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, [scanning, load]);

  const accounts = state.accounts || [];
  useEffect(() => { if (!state.loading && !accounts.length && !state.error) setTab('accounts'); }, [state.loading, accounts.length, state.error]);

  const connect = async (hint) => {
    setBusy('connect');
    const r = await api('/connect', { method: 'POST', body: hint ? { hint } : {} });
    if (r.ok && r.data.url) { window.location.assign(r.data.url); return; }
    setBusy(null);
    setNote({ ok: false, text: r.data?.error || 'Couldn’t open Google. Try again.' });
  };
  const connectIcloud = async (email, password) => {
    setBusy('icloud');
    const r = await api('/icloud', { method: 'POST', body: { email, password } });
    setBusy(null);
    if (r.ok) setNote({ ok: true, text: `${r.data.email} is connected. Finances is reading it now.` });
    load();
    return r.ok ? null : (r.data?.error || 'Couldn’t connect iCloud Mail. Try again.');
  };
  const scan = async () => {
    setBusy('scan');
    const r = await api('/scan', { method: 'POST' });
    setBusy(null);
    if (!r.ok) setNote({ ok: false, text: r.data?.error || 'Couldn’t start the scan.' });
    load();
  };
  const remove = async (a) => {
    setBusy(`rm:${a.id}`);
    const r = await api(`/accounts/${a.id}`, { method: 'DELETE' });
    setBusy(null);
    setNote(r.ok ? { ok: true, text: a.provider === 'icloud' ? `${a.email} is disconnected. You can also delete Hive’s app-specific password at account.apple.com.` : `${a.email} is disconnected, and Google has been told to forget Hive’s access.` } : { ok: false, text: r.data?.error || 'Couldn’t remove it.' });
    load();
  };
  const mark = async (key, m) => {
    // Shown at once; the server catches up.
    setState((s) => ({ ...s, marks: [...(s.marks || []).filter((x) => x.key !== key), ...(m ? [{ key, mark: m, marked_at: new Date().toISOString() }] : [])] }));
    const r = await api('/marks', { method: 'POST', body: { key, mark: m } });
    if (!r.ok) { setNote({ ok: false, text: r.data?.error || 'Couldn’t save that.' }); load(); }
  };

  const found = useMemo(() => groupFindings(state.scan?.result, state.marks), [state.scan, state.marks]);

  const [open, setOpen] = useState(null); // the charge whose sheet is up
  const openCharge = found.active.concat(found.stopped).find((r) => r.key === open) || null;
  const ready = signedIn && !state.loading && !state.error;

  return (
    <AppShell app="finances" onHome={onHome} className="fin"
      actions={accounts.length > 0 && (
        <ShellButton icon={ArrowsClockwise} label={scanning ? 'Scanning your email' : 'Scan my email now'} onClick={scan}
          disabled={!!busy || scanning} why={scanning ? 'A scan is already running.' : 'Starting a scan…'} />
      )}
      ask={{ placeholder: 'Where could I pay less?', assist: true }}
      fab={{ icon: Plus, label: 'Add an email account', onClick: () => setTab('accounts'), disabled: !signedIn }}>
      <div className="fin-page">
        <nav className="fin-tabs" aria-label="Finances sections">
          {TABS.map((t) => (
            <button key={t.id} type="button" aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
              {t.name}
              {t.id === 'save' && found.ideas.length > 0 && <span className="fin-count">{found.ideas.length}</span>}
            </button>
          ))}
        </nav>
        <div>
          {note && (
            <div className={`fin-note ${note.ok ? 'is-ok' : 'is-bad'}`} role="status">
              {note.ok ? <Check weight="bold" aria-hidden="true" /> : <Warning weight="bold" aria-hidden="true" />}
              <span>{note.text}</span>
              <button type="button" onClick={() => setNote(null)} aria-label="Dismiss"><X weight="bold" aria-hidden="true" /></button>
            </div>
          )}
          {scanning && (
            <div className="fin-scanning" role="status">
              <ArrowsClockwise weight="bold" className="fin-spin" aria-hidden="true" />
              <div><b>Reading your email</b><span>Receipts, renewals and bills from the last 13 months. This usually takes 2 to 5 minutes; you can leave and come back.</span></div>
            </div>
          )}

          {!signedIn && <Empty title="Sign in to Hive to use Finances">It reads your own email, so it needs to know it’s you.</Empty>}
          {signedIn && state.loading && <Empty title="Loading…" />}
          {signedIn && state.error && <Empty title="Finances couldn’t load">{state.error}</Empty>}

          {ready && tab === 'recurring' && (
            <Recurring found={found} scan={state.scan} hasAccounts={accounts.length > 0} scanning={scanning}
              onOpen={setOpen} onSave={() => setTab('save')} onAccounts={() => setTab('accounts')} />
          )}
          {ready && tab === 'save' && (
            <Savings found={found} scan={state.scan} scanning={scanning} onMark={mark} onAccounts={() => setTab('accounts')} />
          )}
          {ready && tab === 'accounts' && (
            <Accounts accounts={accounts} last={state.last} scan={state.scan} busy={busy} scanning={scanning}
              onConnect={connect} onConnectIcloud={connectIcloud} onScan={scan} onRemove={remove} />
          )}
        </div>
      </div>
      {openCharge && <ChargeSheet r={openCharge} onMark={mark} onClose={() => setOpen(null)} />}
    </AppShell>
  );
}

function Empty({ title, children, action }) {
  return <div className="fin-empty"><h2>{title}</h2>{children ? <p>{children}</p> : null}{action}</div>;
}


/* ----------------------------------------------------------- Recurring -- */

/** Whether a charge needs a look: charged after canceling, or the price went up. */
const alarming = (r) => !!(r.stillCharging || (r.price_change && r.price_change.to > r.price_change.from));
const stoppedLabel = (r) => (r.markedAs === 'not_recurring' ? 'Not recurring' : r.markedAs === 'canceled' ? 'You canceled it' : r.status === 'ended' ? 'Ended' : 'Canceled');
const dayDiff = (iso) => {
  const t = new Date(); const a = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((new Date(y, m - 1, d) - a) / 86400000);
};
const inDays = (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 ? `in ${n} days` : `${-n} days ago`);

/**
 * Recurring is a paper receipt on the page: every recurring charge a printed
 * line with a dotted leader to its price. Swipe a line sideways (or press its
 * X) to strike it out and see what you would save; that is only a "what if",
 * nothing is saved or canceled. The line under the total looks ahead through
 * the next 30 days and lights the lines that charge by then.
 */
function Recurring({ found, scan, hasAccounts, scanning, onOpen, onSave, onAccounts }) {
  const [struck, setStruck] = useState(() => new Set());
  const [sort, setSort] = useState('cost');
  const [day, setDay] = useState(0);
  const { active, stopped, ideas } = found;
  const strip = useMemo(() => runway(active, new Date()), [active]);
  // The first day each charge lands in the next 30 days.
  const firstDay = useMemo(() => {
    const m = new Map();
    for (const c of strip.charges) if (!m.has(c.key)) m.set(c.key, c);
    return m;
  }, [strip]);
  const strike = (key) => setStruck((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  if (!scan) {
    return hasAccounts
      ? <Empty title={scanning ? 'Your first scan is running' : 'No scan yet'}>{scanning ? 'Your subscriptions and bills appear here when it finishes.' : 'Run a scan from Email accounts.'}</Empty>
      : <Empty title="Find what you pay for, again and again" action={<button type="button" className="fin-btn is-primary" onClick={onAccounts}><EnvelopeSimple weight="bold" aria-hidden="true" />Connect an email account</button>}>
          Finances reads the receipts, renewals and bills in your email and prints every subscription and recurring charge on one receipt, with what each costs and when it next charges.
        </Empty>;
  }
  const live = active.filter((r) => !struck.has(r.key));
  const perMonth = live.reduce((n, r) => n + monthly(r), 0);
  const base = active.reduce((n, r) => n + monthly(r), 0);
  const saved = (base - perMonth) * 12;
  const unknown = active.filter((r) => !monthly(r)).length;
  const saving = sumIdeas(ideas);

  const due = strip.charges.filter((c) => c.day <= day && !struck.has(c.key));
  const dueTotal = due.reduce((n, c) => n + (c.amount || 0), 0);
  const dayLabel = day === 0 ? 'Today' : day === 1 ? 'Tomorrow' : new Date(Date.now() + day * 86400000).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

  const lineProps = (r) => {
    const fd = firstDay.get(r.key)?.day;
    const isDue = !struck.has(r.key) && fd !== undefined && fd <= day;
    return { r, out: struck.has(r.key), due: isDue, exact: isDue && day > 0 && fd === day, onOpen, onStrike: strike };
  };
  const monthly1 = active.filter((r) => r.cadence === 'monthly' || r.cadence === 'weekly').sort(byMonthly);
  const longer = active.filter((r) => ['quarterly', 'twice_yearly', 'yearly'].includes(r.cadence)).sort(byMonthly);
  const other = active.filter((r) => !['monthly', 'weekly', 'quarterly', 'twice_yearly', 'yearly'].includes(r.cadence)).sort(byMonthly);
  const sub = (rs) => rs.filter((r) => !struck.has(r.key)).reduce((n, r) => n + monthly(r), 0);
  const dateOf = (r) => r.next_charge || firstDay.get(r.key)?.date || '9999';
  const byDate = [...active].sort((a, b) => dateOf(a).localeCompare(dateOf(b)) || a.merchant.localeCompare(b.merchant));
  const lastDue = byDate.reduce((n, r, i) => (firstDay.has(r.key) && firstDay.get(r.key).day <= day ? i : n), -1);

  return (
    <>
      <section className="fin-total" aria-label="Summary">
        <p className="fin-big"><b className="fin-num">{money(perMonth)}</b><span>a month</span></p>
        <small>
          {live.length} recurring charge{live.length === 1 ? '' : 's'}{perMonth > 0 && <>, about <b className="fin-num">{money(perMonth * 12)}</b> a year</>}.
          {unknown > 0 && ` ${unknown} didn’t show an amount, so ${unknown === 1 ? 'it isn’t' : 'they aren’t'} in the total.`}
        </small>
        {struck.size > 0 && (
          <p className="fin-whatif" role="status">
            <span>Striking {struck.size === 1 ? 'that line' : `those ${struck.size} lines`} out would save <b className="fin-num">{money(saved)}</b> a year. Nothing is canceled.</span>
            <button type="button" className="fin-btn is-quiet" onClick={() => setStruck(new Set())}><ArrowClockwise weight="bold" aria-hidden="true" />Reset</button>
          </p>
        )}
      </section>

      <Lookahead strip={strip} day={day} setDay={setDay} struck={struck} label={dayLabel} total={dueTotal} count={due.length} />

      <div className="fin-rc-bar">
        <button type="button" className="fin-btn" onClick={() => setSort(sort === 'cost' ? 'date' : 'cost')}
          aria-label={sort === 'cost' ? 'Ordered by cost. Order by next charge date instead' : 'Ordered by next charge date. Order by cost instead'}>
          <ArrowsDownUp weight="bold" aria-hidden="true" /><span>{sort === 'cost' ? 'By cost' : 'By date'}</span>
        </button>
        {ideas.length > 0 && (
          <button type="button" className="fin-btn" onClick={onSave}>
            <PiggyBank weight="bold" aria-hidden="true" /><span>{saving > 0 ? <>Ways to save <b className="fin-num">{money(saving)}</b> a month</> : `${ideas.length} way${ideas.length === 1 ? '' : 's'} to save`}</span>
          </button>
        )}
      </div>

      {active.length === 0
        ? <Empty title="Nothing recurring found">Nothing in your email looks like a subscription or a repeating bill.</Empty>
        : (
          <article className="fin-rc" aria-label="Receipt of recurring charges">
            <p className="fin-rc-h1">RECURRING CHARGES</p>
            <p className="fin-rc-h2">{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</p>
            <p className="fin-rc-tip">Swipe a line sideways, or press its X, to strike it out and see what you would save.</p>
            {sort === 'cost' ? (
              <>
                {monthly1.length > 0 && <><div className="fin-rc-sec"><span>EVERY MONTH</span><span className="fin-num">{money(sub(monthly1))}</span></div>{monthly1.map((r) => <Line key={r.key} {...lineProps(r)} />)}</>}
                {longer.length > 0 && <><div className="fin-rc-sec"><span>EVERY FEW MONTHS OR YEARLY</span><span className="fin-num">{money(sub(longer))} a mo</span></div>{longer.map((r) => <Line key={r.key} {...lineProps(r)} />)}</>}
                {other.length > 0 && <><div className="fin-rc-sec"><span>NOW AND THEN</span><span /></div>{other.map((r) => <Line key={r.key} {...lineProps(r)} />)}</>}
              </>
            ) : (
              <>
                <div className="fin-rc-sec"><span>IN ORDER OF NEXT CHARGE</span><span /></div>
                {byDate.map((r, i) => (
                  <Fragment key={r.key}>
                    <Line {...lineProps(r)} />
                    {day > 0 && i === lastDue && <div className="fin-rc-tear"><Scissors weight="bold" aria-hidden="true" />Charged by {dayLabel}: <span className="fin-num">{money(dueTotal)}</span></div>}
                  </Fragment>
                ))}
              </>
            )}
            <div className="fin-rc-rule" />
            <div className="fin-rc-tot"><span>A MONTH, ON AVERAGE</span><span className="fin-num">{money(perMonth)}</span></div>
            <div className="fin-rc-tot"><span>A YEAR</span><span className="fin-num">{money(perMonth * 12)}</span></div>
            {struck.size > 0 && <div className="fin-rc-tot is-save"><span>YOU WOULD SAVE</span><span className="fin-num">{money(saved)}</span></div>}
            <div className="fin-rc-rule" />
            <p className="fin-rc-tip is-c">From {scan.result?.accounts?.length || 0} email account{scan.result?.accounts?.length === 1 ? '' : 's'}, scanned {ago(scan.finished_at || scan.started_at)}.<br />Hive never cancels anything for you.</p>
          </article>
        )}

      {stopped.length > 0 && (
        <details className="fin-stopped">
          <summary><CaretDown weight="bold" aria-hidden="true" />Canceled, ended or not recurring ({stopped.length})</summary>
          <ul className="fin-list is-quiet">
            {stopped.map((r) => <ChargeRow key={r.key} r={r} onOpen={onOpen} />)}
          </ul>
        </details>
      )}
      <p className="fin-foot">Finances can miss things and get amounts wrong: check before you cancel anything.</p>
    </>
  );
}

/** One printed line. Swiping it sideways more than 80px strikes it out (or brings it back). */
function Line({ r, out, due, exact, onOpen, onStrike }) {
  const inner = useRef(null);
  const drag = useRef(null);
  const down = (e) => { if (e.target.closest('.fin-rc-x')) return; drag.current = { x: e.clientX, y: e.clientY, on: false, dx: 0 }; };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.on) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.4) { d.on = true; e.currentTarget.setPointerCapture?.(e.pointerId); inner.current.style.transition = 'none'; }
      else if (Math.abs(dy) > 10) { drag.current = null; return; }
    }
    if (d.on) { d.dx = dx; inner.current.style.transform = `translateX(${dx}px)`; }
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.on) return;
    inner.current.style.transition = '';
    inner.current.style.transform = '';
    if (Math.abs(d.dx) > 80) onStrike(r.key);
  };
  const n = r.next_charge ? dayDiff(r.next_charge) : null;
  const longCadence = r.cadence && r.cadence !== 'monthly' && CADENCE[r.cadence];
  return (
    <div className={`fin-rc-ln ${out ? 'is-out' : ''} ${due ? 'is-due' : ''} ${exact ? 'is-exact' : ''}`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="fin-rc-in" ref={inner}>
        <button type="button" className="fin-rc-nm" onClick={() => onOpen(r.key)}>
          <b>{r.merchant}</b>
          <small>{r.next_charge ? `${when(r.next_charge)}${n !== null && n >= 0 && n < 60 ? `, ${inDays(n)}` : ''}` : (r.last_charged ? `last ${when(r.last_charged)}` : CADENCE[r.cadence] || '')}{longCadence && r.next_charge ? `, ${CADENCE[r.cadence]}` : ''}</small>
          {alarming(r) && <span className="fin-rc-flags"><Flags r={r} /></span>}
        </button>
        <span className="fin-rc-dots" aria-hidden="true" />
        <span className="fin-rc-pr fin-num">{r.amount != null ? money(r.amount, r.currency) : '—'}</span>
      </div>
      <button type="button" className="fin-rc-x" onClick={() => onStrike(r.key)}
        aria-label={out ? `Bring back ${r.merchant}` : `Strike out ${r.merchant}`} aria-pressed={out}>
        {out ? <ArrowClockwise weight="bold" aria-hidden="true" /> : <X weight="bold" aria-hidden="true" />}
      </button>
    </div>
  );
}

/** The next 30 days: drag the line (or step a day) to light the charges that land by then. */
function Lookahead({ strip, day, setDay, struck, label, total, count }) {
  const track = useRef(null);
  const dragging = useRef(false);
  const set = (v) => setDay(Math.max(0, Math.min(30, Math.round(v))));
  const fromEvent = (e) => { const b = track.current.getBoundingClientRect(); return ((e.clientX - b.left - 14) / (b.width - 28)) * 30; };
  const byDay = useMemo(() => {
    const m = new Map();
    for (const c of strip.charges) m.set(c.day, (m.get(c.day) || 0) + (c.amount || 0));
    return [...m.entries()];
  }, [strip]);
  const at = (d) => `calc(14px + (100% - 28px) * ${d / 30})`;
  return (
    <section className="fin-look" aria-label="Look ahead">
      <div className="fin-look-row">
        <button type="button" className="fin-step" onClick={() => set(day - 1)} disabled={day <= 0} aria-label="Look one day earlier"><CaretLeft weight="bold" aria-hidden="true" /></button>
        <div className="fin-look-track" ref={track} role="slider" tabIndex={0} aria-label="Look ahead through the next 30 days" aria-valuemin={0} aria-valuemax={30} aria-valuenow={day} aria-valuetext={label}
          onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); set(fromEvent(e)); }}
          onPointerMove={(e) => { if (dragging.current) set(fromEvent(e)); }}
          onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }}
          onKeyDown={(e) => {
            const m = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 7, PageDown: -7, Home: -99, End: 99 }[e.key];
            if (m) { e.preventDefault(); set(day + m); }
          }}>
          <i className="fin-look-fill" style={{ width: at(day) }} />
          <span className="fin-look-bars" aria-hidden="true">
            {byDay.map(([d, amt]) => <i key={d} className={d <= day ? 'is-on' : ''} style={{ left: at(d), height: `${Math.max(5, Math.min(30, Math.sqrt(amt) * 2.2))}px` }} />)}
          </span>
          <i className="fin-look-thumb" style={{ left: at(day) }} />
        </div>
        <button type="button" className="fin-step" onClick={() => set(day + 1)} disabled={day >= 30} aria-label="Look one day later"><CaretRight weight="bold" aria-hidden="true" /></button>
      </div>
      <p className="fin-look-read" aria-live="polite">
        {day === 0 && count === 0 ? 'Today, nothing is due. Drag the line to look ahead.' : <span>{label}: <b className="fin-num">{money(total)}</b> charged across {count} charge{count === 1 ? '' : 's'}{struck.size ? ' (not counting the struck lines)' : ''}</span>}
      </p>
    </section>
  );
}

/** One charge in the list; tapping it opens its sheet. */
function ChargeRow({ r, onOpen }) {
  const per = monthly(r);
  const stopped = r.markedAs || r.status === 'canceled' || r.status === 'ended';
  return (
    <li className="fin-charge">
      <button type="button" className="fin-charge-row" onClick={() => onOpen(r.key)}>
        <span className="fin-merchant">
          <b>{r.merchant}</b>
          <small>{[r.what, r.billed_through && `through ${r.billed_through}`].filter(Boolean).join(', ') || r.category}</small>
        </span>
        <span className="fin-flags">
          <Flags r={r} />
          {!stopped && r.next_charge && <span className="fin-when">Next {when(r.next_charge)}</span>}
          {stopped && <span className="fin-when">{stoppedLabel(r)}</span>}
        </span>
        <span className="fin-amount">
          <b className="fin-num">{r.amount != null ? money(r.amount, r.currency) : '—'}</b>
          <small>{CADENCE[r.cadence]}{per && r.cadence !== 'monthly' ? `, ${money(per, r.currency)}/mo` : ''}</small>
        </span>
        <CaretRight weight="bold" className="fin-caret" aria-hidden="true" />
      </button>
    </li>
  );
}

function Flags({ r }) {
  return (
    <>
      {r.stillCharging && <span className="fin-flag is-bad"><Warning weight="bold" aria-hidden="true" />Charged after you canceled</span>}
      {r.status === 'trial' && <span className="fin-flag is-trial"><Hourglass weight="bold" aria-hidden="true" />Trial{r.trial_ends ? ` ends ${when(r.trial_ends)}` : ''}</span>}
      {r.price_change && r.price_change.to > r.price_change.from && <span className="fin-flag is-bad"><TrendUp weight="bold" aria-hidden="true" />Up {money(r.price_change.to - r.price_change.from, r.currency)}</span>}
    </>
  );
}

/** A charge in the rising sheet: what it costs, when, how to stop it, and the person's marks. */
function ChargeSheet({ r, onMark, onClose }) {
  const per = monthly(r);
  const stopped = r.markedAs || r.status === 'canceled' || r.status === 'ended';
  const status = [
    r.amount != null ? `${money(r.amount, r.currency)} ${CADENCE[r.cadence] || ''}`.trim() : 'Amount unknown',
    per && r.cadence !== 'monthly' ? `${money(per, r.currency)} a month` : null,
    stopped ? stoppedLabel(r) : r.next_charge ? `next ${when(r.next_charge)}` : null,
  ].filter(Boolean).join(', ');
  const hasFlags = r.stillCharging || r.status === 'trial' || (r.price_change && r.price_change.to > r.price_change.from);
  return (
    <DetailSheet app="finances" title={r.merchant} status={status} onClose={onClose}
      actions={r.markedAs
        ? <button type="button" className="hs-btn quiet" onClick={() => onMark(r.key, null)}><ArrowClockwise weight="bold" aria-hidden="true" />Undo “{stoppedLabel(r)}”</button>
        : <>
            <button type="button" className="hs-btn" onClick={() => { onMark(r.key, 'canceled'); onClose(); }}><Check weight="bold" aria-hidden="true" />I canceled it</button>
            <button type="button" className="hs-btn quiet" onClick={() => { onMark(r.key, 'not_recurring'); onClose(); }}><X weight="bold" aria-hidden="true" />Not a recurring charge</button>
          </>}>
      <div data-private="">
        {hasFlags && <div className="fin-sheet-flags"><Flags r={r} /></div>}
        {(r.what || r.billed_through || r.category) && (
          <p className="fin-sheet-what">{[r.what, r.billed_through && `through ${r.billed_through}`].filter(Boolean).join(', ') || r.category}</p>
        )}
        <Module title="Charges">
          {r.last_charged && <Row title="Last charged" trail={when(r.last_charged)} />}
          {r.next_charge && <Row title="Next charge" trail={when(r.next_charge)} />}
          {r.status === 'trial' && r.trial_ends && <Row title="Trial ends" trail={when(r.trial_ends)} />}
          {r.price_change && <Row title="Price change" detail={r.price_change.effective ? `From ${when(r.price_change.effective)}` : undefined} trail={`${money(r.price_change.from, r.currency)} to ${money(r.price_change.to, r.currency)}`} />}
          {!r.last_charged && !r.next_charge && !r.price_change && <Row title="No dates found in your email" />}
        </Module>
        {(r.manage || r.account) && (
          <Module title="Where it comes from">
            {r.manage && <Row title="To change or cancel" detail={r.manage} />}
            {r.account && <Row title="Emails go to" detail={r.account} />}
          </Module>
        )}
      </div>
    </DetailSheet>
  );
}

/* --------------------------------------------------------- Save money -- */

function Savings({ found, scan, scanning, onMark, onAccounts }) {
  if (!scan) {
    return <Empty title={scanning ? 'Your first scan is running' : 'Nothing to suggest yet'} action={scanning ? null : <button type="button" className="fin-btn is-primary" onClick={onAccounts}><EnvelopeSimple weight="bold" aria-hidden="true" />Email accounts</button>}>
      Ways to save come from what Finances finds in your email: price rises, overlapping services, trials about to charge, and bills that crept up.
    </Empty>;
  }
  const { ideas, hiddenIdeas } = found;
  const total = sumIdeas(ideas);
  return (
    <>
      <section className="fin-lede is-save" aria-label="Summary">
        {ideas.length
          ? <p>{total > 0 ? <>You could keep about <b className="fin-num">{money(total)}</b> a month</> : <>Found <b>{ideas.length}</b> place{ideas.length === 1 ? '' : 's'} to look</>}{total > 0 ? <>, <b className="fin-num">{money(total * 12)}</b> a year.</> : '.'}</p>
          : <p>Nothing stands out right now.</p>}
        {ideas.length > 0 && total > 0 && <small>Estimates from your emails. Some may overlap.</small>}
      </section>
      {ideas.length > 0 && (
        <ol className="fin-ideas" aria-label="Ways to save">
          {ideas.map((i) => (
            <li key={i.key} className={`fin-idea k-${i.kind}`}>
              <PiggyBank weight="bold" aria-hidden="true" className="fin-idea-icon" />
              <div className="fin-idea-text">
                <h3>{i.title}</h3>
                <p>{i.detail}</p>
              </div>
              <div className="fin-idea-side">
                {i.monthly_savings != null && <b className="fin-num">{money(i.monthly_savings, i.currency)}<small>/mo</small></b>}
                <button type="button" className="fin-btn is-quiet" onClick={() => onMark(i.key, 'hidden')}><X weight="bold" aria-hidden="true" />Hide</button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {hiddenIdeas.length > 0 && (
        <details className="fin-stopped">
          <summary><CaretDown weight="bold" aria-hidden="true" />Hidden ({hiddenIdeas.length})</summary>
          <ul className="fin-plain">
            {hiddenIdeas.map((i) => <li key={i.key}><span>{i.title}</span><button type="button" className="fin-btn is-quiet" onClick={() => onMark(i.key, null)}>Show again</button></li>)}
          </ul>
        </details>
      )}
    </>
  );
}

/* ----------------------------------------------------- Email accounts -- */

/** iCloud Mail: email plus an Apple app-specific password, checked with Apple before it is kept. */
function IcloudForm({ email: startEmail = '', busy, onSubmit, onClose }) {
  const [email, setEmail] = useState(startEmail);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const err = await onSubmit(email.trim(), password);
    if (err) setError(err); else { setPassword(''); onClose(); }
  };
  return (
    <form className="fin-icloud" onSubmit={submit} data-private>
      <h3><AppleLogo weight="fill" aria-hidden="true" />Connect iCloud Mail</h3>
      <ol>
        <li>Go to <a href="https://account.apple.com" target="_blank" rel="noopener noreferrer">account.apple.com</a> and sign in.</li>
        <li>Open <b>Sign-In and Security</b>, then <b>App-Specific Passwords</b>.</li>
        <li>Make one called “Hive Finances” and paste it below.</li>
      </ol>
      <label>
        <span>iCloud email</span>
        <input type="email" inputMode="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@icloud.com" />
      </label>
      <label>
        <span>App-specific password</span>
        <input type="password" autoComplete="off" spellCheck={false} autoCapitalize="none" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="xxxx-xxxx-xxxx-xxxx" />
      </label>
      {error && <p className="fin-icloud-err" role="alert">{error}</p>}
      <p className="fin-icloud-note">It only lets Finances read mail. Your Apple ID password stays with Apple.</p>
      <div className="fin-acc-actions">
        <button type="submit" className="fin-btn is-primary" disabled={!!busy || !email || !password}>{busy === 'icloud' ? 'Checking with Apple…' : 'Connect'}</button>
        <button type="button" className="fin-btn is-quiet" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

function Accounts({ accounts, last, scan, busy, scanning, onConnect, onConnectIcloud, onScan, onRemove }) {
  const [confirm, setConfirm] = useState(null);
  const [icloud, setIcloud] = useState(null); // null, or the email to start the form with
  return (
    <>
      <section className="fin-acc-head">
        <h2>Email accounts</h2>
        <p>Connect each Gmail or iCloud Mail account where receipts and bills arrive. Finances reads them, never changes or sends anything.</p>
      </section>
      {accounts.length > 0 && (
        <ul className="fin-accounts">
          {accounts.map((a) => (
            <li key={a.id}>
              <EnvelopeSimple weight="bold" aria-hidden="true" />
              <div>
                <b>{a.email}</b>
                <small className={a.status === 'reconnect' || a.last_error ? 'is-bad' : ''}>{a.last_error || (a.status === 'reconnect' ? 'It stopped working. Connect it again.' : '') || `${a.provider === 'icloud' ? 'iCloud Mail' : 'Gmail'}, connected ${when(a.created_at)}`}</small>
              </div>
              {a.status === 'reconnect' && <button type="button" className="fin-btn" disabled={!!busy} onClick={() => (a.provider === 'icloud' ? setIcloud(a.email) : onConnect(a.email))}>Reconnect</button>}
              {confirm === a.id
                ? <span className="fin-confirm">
                    <button type="button" className="fin-btn is-danger" disabled={!!busy} onClick={() => { setConfirm(null); onRemove(a); }}>Remove</button>
                    <button type="button" className="fin-btn is-quiet" onClick={() => setConfirm(null)}>Keep</button>
                  </span>
                : <button type="button" className="fin-btn is-quiet" aria-label={`Remove ${a.email}`} onClick={() => setConfirm(a.id)}><Trash weight="bold" aria-hidden="true" /></button>}
            </li>
          ))}
        </ul>
      )}
      {icloud !== null && <IcloudForm key={icloud} email={icloud} busy={busy} onSubmit={onConnectIcloud} onClose={() => setIcloud(null)} />}
      <div className="fin-acc-actions">
        <button type="button" className="fin-btn is-primary" disabled={!!busy} onClick={() => onConnect()}>
          <Plus weight="bold" aria-hidden="true" />{busy === 'connect' ? 'Opening Google…' : accounts.length ? 'Add a Gmail account' : 'Connect Gmail'}
        </button>
        {icloud === null && (
          <button type="button" className="fin-btn" disabled={!!busy} onClick={() => setIcloud('')}>
            <AppleLogo weight="fill" aria-hidden="true" />Add iCloud Mail
          </button>
        )}
        {accounts.length > 0 && (
          <button type="button" className="fin-btn" disabled={!!busy || scanning} onClick={onScan}>
            <ArrowsClockwise weight="bold" aria-hidden="true" />{scanning ? 'Scanning…' : busy === 'scan' ? 'Starting…' : 'Scan now'}
          </button>
        )}
      </div>
      {last && !scanning && (
        <p className="fin-foot">
          {last.status === 'failed' ? <span className="is-bad">The last scan didn’t finish: {last.error || 'try again'}. </span> : null}
          {scan ? `Last full scan ${ago(scan.finished_at || scan.started_at)}, ${scan.emails_read} emails looked at. ` : ''}Finances scans again by itself every Monday.
        </p>
      )}
      <aside className="fin-privacy">
        <ShieldCheck weight="bold" aria-hidden="true" />
        <p>Only you see Finances. It looks at receipts, renewals and bills from the last 13 months, and keeps what it found (names, amounts, dates), never the emails themselves. Removing a Gmail account tells Google to cancel Hive’s access; for iCloud, also delete the app-specific password at account.apple.com.</p>
      </aside>
    </>
  );
}
