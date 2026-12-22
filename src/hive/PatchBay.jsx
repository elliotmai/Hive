import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck, CaretRight, CheckSquare, GoogleLogo, Link as LinkIcon, Plus, Trash, Users, Warning } from '@phosphor-icons/react';
import { callApi } from '@/data/api';
import { linkGoogle, loginToOffer, sameEmail } from './googleLink';
import { colorOf } from './calendarModel';
import { RANCH_ADDRESSES, RANCH_EMAIL, TOOLS, accountLabel, checkedText, feedsText, isRanch, layoutCables, linksOf, toolOf } from './patchModel';

/**
 * The patch bay at the top of Settings: every linked Google account is a jack
 * on the top row, every tool that uses Google is a jack on the bottom row, and
 * a cable between them is one switch on that account (Calendar, Tasks, or
 * Household sharing). Tap an account, then a tool, to plug or unplug it. The
 * same accounts and switches as the old Linked Google accounts page, which is
 * still where Google sends you back after linking. See patchModel.js.
 */
const ICONS = { calendar: CalendarCheck, tasks: CheckSquare, house: Users };

export function PatchBay({ household, loginEmail = '' }) {
  const [state, setState] = useState({ loading: true });
  const [sel, setSel] = useState(null);
  const [note, setNote] = useState(null); // { text, bad, undo }
  const [working, setWorking] = useState(null);
  const [detail, setDetail] = useState(false);
  const [addresses, setAddresses] = useState(false);
  const [list, setList] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [geo, setGeo] = useState({ cables: [], plugs: [] });
  const panel = useRef(null);
  const seen = useRef(new Set());
  const live = useRef(true);
  const noteTimer = useRef(null);
  useEffect(() => { live.current = true; return () => { live.current = false; clearTimeout(noteTimer.current); }; }, []);

  const load = useCallback(async () => {
    const r = await callApi('/api/google/accounts');
    if (!live.current) return;
    setState(r.ok ? { loading: false, accounts: r.data.accounts } : { loading: false, error: r.data?.error || 'Hive couldn’t load your Google accounts. Try again.' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const accounts = useMemo(() => state.accounts || [], [state.accounts]);
  const others = (household?.members || []).filter((m) => !m.me).map((m) => m.name).filter(Boolean);
  const said = (text, undo, bad = false) => {
    setNote({ text, undo, bad });
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), undo ? 7000 : 4000);
  };

  // The default pick: the first account, so cables light up from the start.
  const picked = sel && (sel.k === 'tool' || accounts.some((a) => a.id === sel.id)) ? sel : accounts[0] ? { k: 'src', id: accounts[0].id } : null;
  const account = picked?.k === 'src' ? accounts.find((a) => a.id === picked.id) : null;

  const change = async (a, patch) => {
    setWorking(a.id);
    setState((st) => ({ ...st, accounts: st.accounts.map((x) => (x.id === a.id ? { ...x, ...patch } : x)) }));
    const r = await callApi(`/api/google/accounts/${a.id}`, { method: 'PATCH', body: patch });
    setWorking(null);
    if (!r.ok) { said(r.data?.error || 'Hive couldn’t change that. Try again.', null, true); load(); }
    return r.ok;
  };
  const flip = async (a, toolId) => {
    const t = toolOf(toolId);
    const next = !a[t.field];
    const name = accountLabel(a.email).name;
    if (!(await change(a, { [t.field]: next }))) return;
    const text = !next ? `Unplugged ${name} from ${t.label}.` : t.id === 'house' ? `${name} is now visible to your household.` : `${name} now feeds ${t.label}.`;
    said(text, () => change(a, { [t.field]: !next }).then(() => setNote(null)));
  };
  const tap = (kind, id) => {
    if (picked && picked.k !== kind) {
      const a = accounts.find((x) => x.id === (kind === 'src' ? id : picked.id));
      const toolId = kind === 'tool' ? id : picked.id;
      if (a && working !== a.id) flip(a, toolId);
      return;
    }
    setSel({ k: kind, id });
  };

  const link = async (hint) => {
    setWorking('connect');
    const r = await linkGoogle(hint);
    if (r.ok) return;
    setWorking(null);
    said(r.error, null, true);
  };
  const remove = async (a) => {
    setConfirm(null);
    setWorking(a.id);
    const r = await callApi(`/api/google/accounts/${a.id}`, { method: 'DELETE' });
    setWorking(null);
    said(r.ok ? `${a.email} is unlinked, and Google was told to forget it.` : r.data?.error || 'Hive couldn’t remove that. Try again.', null, !r.ok);
    setSel(null);
    load();
  };

  // Cables are drawn from where the jacks really are, so the layout can wrap and the cables follow.
  const measure = useCallback(() => {
    const p = panel.current;
    if (!p) return;
    const pr = p.getBoundingClientRect();
    const at = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2 - pr.left, y: r.top + r.height / 2 - pr.top }; };
    const srcPos = {};
    const toolPos = {};
    p.querySelectorAll('[data-src] .pb-ring').forEach((el) => { srcPos[el.parentNode.dataset.src] = at(el); });
    p.querySelectorAll('[data-tool] .pb-ring').forEach((el) => { toolPos[el.parentNode.dataset.tool] = at(el); });
    setGeo({ ...layoutCables(linksOf(accounts), srcPos, toolPos), w: pr.width, h: pr.height });
  }, [accounts]);
  useLayoutEffect(() => { measure(); }, [measure, picked?.id]);
  useEffect(() => {
    const p = panel.current;
    if (!p || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => measure());
    ro.observe(p);
    document.fonts?.ready?.then(() => measure());
    return () => ro.disconnect();
  }, [measure]);

  const hot = (c) => !picked || (picked.k === 'src' ? picked.id === c.s : picked.id === c.t);
  const plugHot = (p) => !picked || (picked.k === 'src' ? picked.id === p.s : p.t ? picked.id === p.t : geo.cables.some((c) => c.s === p.s && c.t === picked.id));
  const fresh = new Set();
  geo.cables.forEach((c) => { if (!seen.current.has(c.key)) fresh.add(c.key); });
  useEffect(() => { seen.current = new Set(geo.cables.map((c) => c.key)); });

  const byId = Object.fromEntries(accounts.map((a) => [a.id, a]));
  const offer = state.loading || state.error ? '' : loginToOffer(accounts, loginEmail);
  const ranchNudge = !state.loading && !state.error && !offer && !accounts.some((a) => sameEmail(a.email, RANCH_EMAIL)) ? RANCH_EMAIL : '';
  const needs = accounts.filter((a) => a.status === 'reconnect');
  const links = linksOf(accounts);
  const pieces = feedsText(picked, accounts, others);

  return (
    <section className="pb" aria-label="Google accounts and the tools that use them" data-pb>
      <h2 className="pb-h">Plug each account into the tools that use it.</h2>
      <p className="pb-sub">Tap an account, then a tool, to connect or disconnect them. Your household sees only what you plug into Household.</p>

      <div className="pb-panel" ref={panel}>
        <i className="pb-screw a" aria-hidden="true" /><i className="pb-screw b" aria-hidden="true" /><i className="pb-screw c" aria-hidden="true" /><i className="pb-screw d" aria-hidden="true" />
        <div className="pb-eng">Accounts</div>
        <div className="pb-row">
          {accounts.map((a) => {
            const on = picked?.k === 'src' && picked.id === a.id;
            const lb = accountLabel(a.email);
            return (
              <button key={a.id} type="button" className={`pb-jack ${a.status === 'reconnect' ? 'warn' : ''}`} data-src={a.id} aria-pressed={on}
                aria-label={`${lb.name}, ${a.email}${a.status === 'reconnect' ? ', needs linking again' : ''}. ${on ? 'Selected. Tap a tool to plug it in or unplug it.' : 'Tap to select.'}`} onClick={() => tap('src', a.id)}>
                <span className="pb-lb">{lb.name}<small>{lb.sub}</small></span>
                <span className="pb-ring"><GoogleLogo weight="bold" aria-hidden="true" />{a.status === 'reconnect' && <Warning className="pb-warn" weight="fill" aria-hidden="true" />}</span>
              </button>
            );
          })}
          <button type="button" className="pb-jack ghost" onClick={() => link()} disabled={working === 'connect' || state.loading} aria-label="Link another Google account">
            <span className="pb-lb">{working === 'connect' ? 'Opening Google…' : 'Link'}<small>Google account</small></span>
            <span className="pb-ring"><Plus weight="bold" aria-hidden="true" /></span>
          </button>
        </div>
        <div className="pb-gap" />
        <div className="pb-row">
          {TOOLS.map((t) => {
            const on = picked?.k === 'tool' && picked.id === t.id;
            const Ico = ICONS[t.id];
            const armed = picked?.k === 'src';
            return (
              <button key={t.id} type="button" className={`pb-jack ${armed ? 'armed' : ''}`} data-tool={t.id} aria-pressed={on}
                aria-label={`${t.label}${t.id === 'house' && others.length ? `, ${others.join(' and ')}` : ''}. ${armed && account ? `Tap to plug in or unplug ${accountLabel(account.email).name}.` : 'Tap to select.'}`} onClick={() => tap('tool', t.id)}>
                <span className="pb-ring"><Ico weight="bold" aria-hidden="true" /></span>
                <span className="pb-lb">{t.label}{t.id === 'house' && others.length > 0 && <small>{others.join(', ')}</small>}</span>
              </button>
            );
          })}
        </div>
        <div className="pb-eng low">Tools</div>
        <svg className="pb-cab" width={geo.w || 0} height={geo.h || 0} aria-hidden="true">
          {geo.cables.map((c) => {
            const col = colorOf(byId[c.s]?.color);
            const lit = hot(c);
            const nw = fresh.has(c.key);
            return (
              <g key={c.key} opacity={lit ? 1 : 0.35}>
                <path className={`pb-cable ${nw ? 'new' : ''}`} pathLength="1" d={c.d} stroke={col} strokeWidth="7" />
                <path className={`pb-cable ${nw ? 'new' : ''}`} pathLength="1" d={c.d} stroke="#fff" strokeOpacity=".28" strokeWidth="1.6" transform="translate(-1.6 -1)" />
              </g>
            );
          })}
          {geo.plugs.map((p) => {
            const col = colorOf(byId[p.s]?.color);
            return (
              <g key={p.key} opacity={plugHot(p) ? 1 : 0.5}>
                <circle cx={p.x} cy={p.y} r="12" fill="#0b1010" />
                <circle cx={p.x} cy={p.y} r="10" fill={col} />
                <circle cx={p.x} cy={p.y} r="5.5" fill="#0b1010" fillOpacity=".55" />
                <circle cx={p.x - 3} cy={p.y - 3.5} r="2" fill="#fff" fillOpacity=".45" />
              </g>
            );
          })}
        </svg>
      </div>

      <p className="pb-feeds" role="status" aria-live="polite">
        {state.loading ? 'Loading your accounts…' : state.error ? state.error : pieces.map((p, i) => (p.strong ? <b key={i}>{p.text}</b> : <span key={i}>{p.text}</span>))}
      </p>
      {note && (
        <p className={`pb-note ${note.bad ? 'bad' : ''}`} role={note.bad ? 'alert' : 'status'}>
          <span>{note.text}</span>
          {note.undo && <button type="button" className="pill" onClick={() => { note.undo(); setNote(null); }}>Undo</button>}
        </p>
      )}

      {needs.length > 0 && (
        <div className="set-state warn" role="status">
          <i className="set-dot warn" aria-hidden="true" />
          <span className="set-text"><b>{needs.length === 1 ? `${needs[0].email} needs linking again` : `${needs.length} accounts need linking again`}</b><small>Google stopped accepting {needs.length === 1 ? 'it' : 'them'}. Link again to pick up where it left off.</small></span>
          <button type="button" className="pill strong" disabled={working === 'connect'} onClick={() => link(needs[0].email)}>Link again</button>
        </div>
      )}
      {(offer || ranchNudge) && (
        <div className="pb-nudge" role="status">
          <span className="set-text"><b>Link {offer || ranchNudge}</b>
            <small>{offer ? 'It’s the account you sign in to Hive with. Link it once and Calendar and Tasks use it.' : 'The shared ranch account: household calendar and tasks, plus the egg, GLXY and receipt addresses.'}</small></span>
          <button type="button" className="pill strong" disabled={working === 'connect'} onClick={() => link(offer || ranchNudge)}>Link it</button>
        </div>
      )}

      {account && (
        <div className="pb-detail hs-card">
          <button type="button" className="pb-dh" aria-expanded={detail} onClick={() => setDetail((v) => !v)}>
            <i className="pb-dot" style={{ background: colorOf(account.color) }} aria-hidden="true" />
            <span className="set-text"><b>{account.email}</b><small>{account.status === 'ok' ? checkedText(account.last_ok_at) : 'Needs linking again.'} Details</small></span>
            <CaretRight className="pb-car" weight="bold" aria-hidden="true" />
          </button>
          {detail && (
            <div className="pb-db">
              {isRanch(account.email) && (
                <>
                  <button type="button" className="pb-dh sub" aria-expanded={addresses} onClick={() => setAddresses((v) => !v)}>
                    <span className="set-text"><b>Addresses on this account</b><small>{RANCH_ADDRESSES.length} addresses, one Google sign-in</small></span>
                    <CaretRight className="pb-car" weight="bold" aria-hidden="true" />
                  </button>
                  {addresses && (
                    <ul className="pb-addr">
                      {RANCH_ADDRESSES.map((x) => <li key={x.name}><b>{x.name}@</b><small>{x.note}</small></li>)}
                      <li className="pb-mini">Linking ranch@ covers all five, because they are addresses on one Google account.</li>
                    </ul>
                  )}
                </>
              )}
              {confirm === account.id ? (
                <div className="pb-confirm" role="alertdialog" aria-label={`Unlink ${account.email}`}>
                  <p>Unlink {account.email}? Its events and tasks leave Hive. Nothing is deleted in Google.</p>
                  <span className="row-actions">
                    <button type="button" className="pill" onClick={() => setConfirm(null)}>Keep it linked</button>
                    <button type="button" className="pill strong" disabled={working === account.id} onClick={() => remove(account)}>Unlink</button>
                  </span>
                </div>
              ) : (
                <button type="button" className="pill pb-unlink" disabled={working === account.id} onClick={() => setConfirm(account.id)}><Trash weight="bold" aria-hidden="true" />Unlink {accountLabel(account.email).name}</button>
              )}
            </div>
          )}
        </div>
      )}

      {links.length > 0 && (
        <div className="pb-detail hs-card">
          <button type="button" className="pb-dh" aria-expanded={list} onClick={() => setList((v) => !v)}>
            <LinkIcon className="pb-lead" weight="bold" aria-hidden="true" />
            <span className="set-text"><b>All connections</b><small>{links.length} {links.length === 1 ? 'cable' : 'cables'} plugged in</small></span>
            <CaretRight className="pb-car" weight="bold" aria-hidden="true" />
          </button>
          {list && (
            <ul className="pb-conns">
              {links.map((l) => {
                const a = byId[l.s];
                return (
                  <li key={l.key}>
                    <span><i className="pb-dot" style={{ background: colorOf(a.color) }} aria-hidden="true" />{accountLabel(a.email).name} to {toolOf(l.t).label}</span>
                    <button type="button" className="pill" disabled={working === a.id} onClick={() => flip(a, l.t)} aria-label={`Unplug ${accountLabel(a.email).name} from ${toolOf(l.t).label}`}>Unplug</button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
