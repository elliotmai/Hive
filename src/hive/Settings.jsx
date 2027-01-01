import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CalendarCheck, CaretRight, ChartBar, Check, Envelope, GoogleLogo, House, Key, MagnifyingGlass, Microphone, Monitor, PaintBrush, SquaresFour, UserCircle, Users, X } from '@phosphor-icons/react';
import { forgetUsage, setUsageOn, usageOn } from './usage';
import { linkGoogle, loginToOffer } from './googleLink';
import { ACCOUNT_COLORS } from './calendarModel';
import { FEEDBACK_URL } from '@/config/app';
import { useTheme } from '@/context/ThemeContext';
import { callApi } from '@/data/api';
import { forgetJoinCode, joinLink, pendingJoinCode } from './joinCode';
import { connectGoogle, GOOGLE_CHANGED, googleStatus, takeGoogleResult } from './googleConnect';
import { homeStyle } from './look';
import { AppShell, DetailSheet, Module, Row as ShellRow } from './shell';
import { PatchBay } from './PatchBay';
import { HOME_CHOICES, IDLE_CHOICES, NIGHT_CHOICES, PAGES, QUIET_FROM, QUIET_UNTIL, START_CHOICES, THEME_CHOICES, hourText, searchSettings } from './settingsModel';
import {
  authMessage, brainKeys, makeBrainKey, revokeBrainKey, linkAlexaVoice, alexaVoices, unlinkAlexaVoices, createAccount, createHousehold, eventPartners, householdMessage, makeEventPartner, removeEventPartner, removeMember, inviteCode, newInviteCode, joinHousehold, myHousehold,
  pairAsScreen, removeScreen, screenCode, setScreenShare, showCode, resendConfirmation, resetPassword, setMyName, setNewPassword, signInWithEmail, signInWithGoogle, signOut,
  screenTheme,
} from './account';
import { ThemePicker } from './ThemePicker';
import { TV_THEMES } from './themes';

/**
 * Settings, redesigned as an app in the shared shell (docs/redesign-shell.md):
 * Hive top left, then the common choices written as sentences you tap to
 * change ("Open Hive to the home screen."), then the same four groups as
 * before (Account, Household, Connected, This device), each page one tap in on
 * the rising detail sheet. There is no Ask bar here: search finds a page or a
 * sentence instead.
 *
 * Pages: account (sign in, your name), household (people, invites, event
 * partners), screen (household screens and what of yours they show), google,
 * gaccounts (any number of linked Google accounts, each shown to the household or not),
 * email (order and booking emails become drafts to approve),
 * notify (phone notifications through ntfy), brain (Hive Brain keys), usage
 * and device (home screen, idle, theme). `start` opens straight to one of them.
 */
export function Settings({ start = null, user, recovering, account, settings, setSettings, onResetLayout, onClose, onLook, onEdit, look, setLook, fridge = false }) {
  const signedIn = Boolean(user && !user.screen);
  const pages = visiblePages(account, user);
  const fix = (p) => (p && pages.includes(p) ? p : p === 'google' || p === 'gaccounts' || p === 'email' || p === 'household' ? (pages.includes('account') ? 'account' : null) : null);
  const [page, setPage] = useState(() => fix(recovering ? 'account' : start || (signedIn && pendingJoinCode() ? 'household' : null)));
  const valid = page && pages.includes(page) ? page : null;

  const [household, reloadHousehold] = useLoad(signedIn ? myHousehold : null);
  const [google, reloadGoogle] = useLoad(signedIn ? googleStatus : null, (e) => ({ connected: false, failed: true, reason: e.message }));
  const [keys, reloadKeys] = useLoad(signedIn ? brainKeys : null, () => []);
  const [name, setName] = useState(user?.name || '');
  useEffect(() => { setName(user?.name || ''); }, [user?.name]);

  const root = useRef(null);
  // onClose is a new function on every Hive render (the board refreshes and the
  // clock ticks), so it is read through a ref: depending on it re-ran this effect
  // and pulled focus off whatever field you were typing in, closing the keyboard.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const openRef = useRef(valid);
  openRef.current = valid;
  useEffect(() => {
    const prev = document.activeElement;
    // Focus the app itself (not the Hive button, which would draw a ring on every open).
    if (!openRef.current) root.current?.focus({ preventScroll: true });
    // The detail sheet takes Escape first; with no page open, Escape leaves Settings.
    const esc = (e) => { if (e.key === 'Escape' && !openRef.current) closeRef.current(); };
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('keydown', esc); prev?.focus?.(); };
  }, []);

  const ctx = {
    user, account, settings, setSettings, onResetLayout, onLook, onEdit, recovering, onClose, look, setLook, fridge,
    household, reloadHousehold, google, reloadGoogle, keys, reloadKeys, name, setName, go: setPage,
  };
  const title = valid === 'account' && recovering && user ? 'New password' : valid === 'account' && !user ? 'Sign in' : PAGES[valid]?.title;

  return (
    <div className="set-app hive-layer" ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Settings">
      <AppShell app="settings" onHome={onClose} ask={false} className="hs-has-dock">
        <SettingsHome ctx={ctx} pages={pages} onPick={setPage} />
      </AppShell>
      {valid && (
        <DetailSheet app="settings" title={title} onClose={() => setPage(null)}>
          <SheetTitle.Provider value={title}><div className="set-page"><Page id={valid} ctx={ctx} /></div></SheetTitle.Provider>
        </DetailSheet>
      )}
    </div>
  );
}

/** The detail sheet's title, so a page doesn't repeat it as its own heading. */
const SheetTitle = createContext(null);

/** Which pages make sense for who's here. */
function visiblePages(account, user) {
  if (!account?.on) return ['device'];
  if (!user) return ['account', 'screen', 'device'];
  if (user.screen) return ['account', 'device'];
  return ['account', 'household', 'screen', 'google', 'gaccounts', 'email', 'notify', 'brain', 'alexa', 'usage', 'device'];
}

function useLoad(fn, onError = () => null) {
  const [v, setV] = useState(undefined);
  const fnRef = useRef(fn); fnRef.current = fn;
  const errRef = useRef(onError); errRef.current = onError;
  const has = Boolean(fn);
  const reload = useCallback(() => {
    if (!fnRef.current) return;
    fnRef.current().then(setV).catch((e) => setV(errRef.current(e)));
  }, []);
  useEffect(() => { if (has) reload(); }, [has, reload]);
  return [v, reload];
}

function useRun() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ text: '', bad: false });
  const run = async (fn, explain = authMessage) => {
    setBusy(true); setMsg({ text: '', bad: false });
    try { return await fn(); } catch (e) { const t = explain(e); if (t) setMsg({ text: t, bad: true }); return undefined; } finally { setBusy(false); }
  };
  const Msg = () => (msg.text ? <p className={`auth-msg ${msg.bad ? 'bad' : ''}`} role={msg.bad ? 'alert' : 'status'}>{msg.text}</p> : null);
  return { busy, run, setMsg, Msg };
}

/* ------------------------------------------------------------- pieces -- */

const initial = (s) => (String(s || '').trim()[0] || '?').toUpperCase();

/** A person, drawn as one cell of the hive. */
function Cell({ name, me = false, big = false }) {
  return <span className={`cell ${me ? 'me' : ''} ${big ? 'big' : ''}`} aria-hidden="true"><span>{initial(name)}</span></span>;
}

const I = { people: Users, screen: Monitor, calendar: CalendarCheck, google: GoogleLogo, bell: Bell, mail: Envelope, key: Key, home: House, chart: ChartBar };
const Icon = ({ k }) => { const C = I[k]; return <span className="set-ico" aria-hidden="true">{C && <C weight="bold" />}</span>; };
const Chev = () => <CaretRight className="set-chev" weight="bold" aria-hidden="true" />;

function Group({ label, foot, top = false, children }) {
  const H = top ? 'h2' : 'h3'; // the list sits under the sheet's h1; a page's groups under its h2
  return (
    <section className="set-group">
      {label && <H className="set-label">{label}</H>}
      <div className="set-list">{children}</div>
      {foot && <p className="set-foot">{foot}</p>}
    </section>
  );
}

/** One line in a list. With onClick it's a button that goes somewhere; otherwise it holds a control. */
function Row({ icon, lead, title, sub, value, onClick, current, children, tone, className = '' }) {
  const inner = (
    <>
      {lead}{icon && <Icon k={icon} />}
      <span className="set-text"><b className={tone ? `tone-${tone}` : ''}>{title}</b>{sub && <small>{sub}</small>}</span>
      {value != null && <span className="set-value">{value}</span>}
      {children}
      {onClick && <Chev />}
    </>
  );
  if (onClick) return <button className={`set-item set-go ${className}`} onClick={onClick} aria-current={current ? 'page' : undefined}>{inner}</button>;
  return <div className={`set-item ${className}`}>{inner}</div>;
}

function PageHead({ title, intro }) {
  const sheet = useContext(SheetTitle);
  if (!intro && title === sheet) return null;
  return (
    <div className="set-head">
      {title !== sheet && <h3>{title}</h3>}
      {intro && <p>{intro}</p>}
    </div>
  );
}

function Dot({ tone }) { return <i className={`set-dot ${tone}`} aria-hidden="true" />; }

/* --------------------------------------------------------------- list -- */

function SettingsHome({ ctx, pages, onPick }) {
  const { user, household, google, keys, name, onLook, onEdit } = ctx;
  const has = (p) => pages.includes(p);
  const pick = (p) => () => onPick(p);
  const gState = googleSummary(google);
  const [q, setQ] = useState('');
  const [flash, setFlash] = useState(null);
  const lines = useRef(null);
  const quiet = useQuiet(has('notify'));
  const shown = ['start', ...(ctx.setLook ? ['home'] : []), 'idle', 'theme', ...(quiet.prefs ? ['quiet'] : [])];
  const hits = useMemo(() => searchSettings(q, { pages, sentences: shown }), [q, pages.join(), shown.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const goTo = (hit) => {
    setQ('');
    if (hit.kind === 'page') { onPick(hit.id); return; }
    if (hit.id === 'look') { onLook(); return; }
    if (hit.id === 'edit') { onEdit(); return; }
    const key = hit.id.slice(2);
    setFlash(key);
    requestAnimationFrame(() => {
      const el = lines.current?.querySelector(`[data-line="${key}"]`);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el?.querySelector('.set-slot')?.focus({ preventScroll: true });
    });
    setTimeout(() => setFlash(null), 1600);
  };

  const members = household?.members || [];
  return (
    <div className="set-home">
      <div className="set-who">
        {signedInHere(user) && members.length > 0 ? (
          <button type="button" className="set-hexes" onClick={pick('household')} aria-label={`${household.name}: ${members.length} ${members.length === 1 ? 'person' : 'people'}. Open Household`}>
            {members.slice(0, 6).map((m) => <Cell key={m.id} name={m.name} me={m.me} big />)}
          </button>
        ) : has('account') ? (
          <button type="button" className="set-hexes" onClick={pick('account')} aria-label={user ? 'Open your account' : 'Sign in to Hive'}>
            {user && !user.screen ? <Cell name={name || user.email} me big /> : <span className="cell big ghost" aria-hidden="true"><span>{user?.screen ? <Monitor weight="bold" /> : '?'}</span></span>}
          </button>
        ) : null}
        <p className="set-who-text">
          {!account(ctx) ? 'This device' : !user ? 'Not signed in' : user.screen ? name || 'Household screen' : household?.name ? `${name || user.email}, ${household.name}` : name || user.email}
        </p>
      </div>

      {!q && has('gaccounts') && <PatchBay household={household} loginEmail={user?.email || ''} />}

      {!q && (
        <section className="set-lines hs-card" ref={lines} aria-label="Quick settings, written as sentences">
          <Sentences ctx={ctx} quiet={quiet} flash={flash} />
        </section>
      )}

      {q ? (
        <Module title={hits.length ? `${hits.length} ${hits.length === 1 ? 'match' : 'matches'}` : null}>
          {hits.length ? hits.map((h) => (
            <ShellRow key={h.id} lead={<HitIcon hit={h} />} title={h.title}
              detail={h.kind === 'sentence' ? 'A sentence at the top of Settings' : h.kind === 'tool' ? 'Home screen' : groupOf(h.id)}
              trail={<CaretRight size={16} weight="bold" aria-hidden="true" />} onClick={() => goTo(h)} />
          )) : (
            <div className="set-none" role="status">
              <b>Nothing called &ldquo;{q.trim()}&rdquo;.</b>
              <span>Try &ldquo;notifications&rdquo;, &ldquo;household&rdquo; or &ldquo;theme&rdquo;.</span>
            </div>
          )}
        </Module>
      ) : (
        <>
          {has('account') && (
            <Module title="Account">
              <ShellRow lead={<span className="set-lead"><UserCircle size={20} weight="bold" /></span>}
                title={!user ? 'Sign in to Hive' : user.screen ? name || 'Household screen' : name || 'Add your name'}
                detail={!user ? 'One account for Hive and every app in it' : user.screen ? 'This device is the household screen' : !user.verified ? `Confirm ${user.email} to finish` : user.email}
                trail={<Chev />} onClick={pick('account')} />
            </Module>
          )}
          {!has('account') && (
            <Module title="Account">
              <ShellRow lead={<span className="set-lead"><Users size={20} weight="bold" /></span>} title="Hive account" detail="Not set up yet. Until it is, each app asks you to sign in on its own." />
            </Module>
          )}

          {(has('household') || has('screen')) && (
            <Module title="Household">
              {has('household') && (
                <ShellRow lead={<span className="set-lead"><Users size={20} weight="bold" /></span>} title={household ? household.name : 'Household'}
                  detail={household === undefined ? 'Loading…' : household ? `${members.length} ${members.length === 1 ? 'person' : 'people'}` : 'Start one, or join with a code'}
                  trail={<Chev />} onClick={pick('household')} />
              )}
              {has('screen') && (
                <ShellRow lead={<span className="set-lead"><Monitor size={20} weight="bold" /></span>} title="Household screen"
                  detail={!user ? 'Make this device the fridge screen' : household?.screens?.length ? household.screens.map((s) => s.name).join(', ') : 'The shared tablet, like the one on the fridge'}
                  trail={<Chev />} onClick={pick('screen')} />
              )}
            </Module>
          )}

          {has('google') && (
            <Module title="Connected">
              <ShellRow lead={<span className="set-lead"><CalendarCheck size={20} weight="bold" /></span>} title="Google Calendar & Tasks"
                detail={<span className="set-status"><Dot tone={gState.tone} />{gState.short}</span>} trail={<Chev />} onClick={pick('google')} />
              <ShellRow lead={<span className="set-lead"><Envelope size={20} weight="bold" /></span>} title="Email to drafts" detail="Orders and bookings, ready to approve" trail={<Chev />} onClick={pick('email')} />
              <ShellRow lead={<span className="set-lead"><Bell size={20} weight="bold" /></span>} title="Phone notifications" detail="With the free ntfy app, plus app keys" trail={<Chev />} onClick={pick('notify')} />
              <ShellRow lead={<span className="set-lead"><Key size={20} weight="bold" /></span>} title="Brain keys"
                detail={keys === undefined ? 'For each computer that reports to Hive Brain' : keys.length ? `${keys.length} ${keys.length === 1 ? 'key' : 'keys'}` : 'None yet'} trail={<Chev />} onClick={pick('brain')} />
              <ShellRow lead={<span className="set-lead"><Microphone size={20} weight="bold" /></span>} title="Alexa voice" detail="Link your voice so an Echo answers as you" trail={<Chev />} onClick={pick('alexa')} />
              <ShellRow lead={<span className="set-lead"><ChartBar size={20} weight="bold" /></span>} title="Help improve the apps" detail="Which screens and buttons get used, never what you type" trail={<Chev />} onClick={pick('usage')} />
            </Module>
          )}

          <Module title="This device">
            <ShellRow lead={<span className="set-lead"><PaintBrush size={20} weight="bold" /></span>} title="Theme & home screen" detail="Fifteen themes, wallpapers, icons, dock, badges, the clock screen" trail={<Chev />} onClick={onLook} />
            <ShellRow lead={<span className="set-lead"><SquaresFour size={20} weight="bold" /></span>} title="Edit home screen" detail="Or press and hold any empty space" trail={<Chev />} onClick={onEdit} />
            <ShellRow lead={<span className="set-lead"><House size={20} weight="bold" /></span>} title="Opening and idle" detail="Opens to, when left alone, light or dark, reset layout" trail={<Chev />} onClick={pick('device')} />
          </Module>

          <p className="set-end">
            <a href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer">Report a bug or ask for a feature</a>
            {user && <button type="button" onClick={() => signOut()}>{user.screen ? 'Stop being the household screen' : 'Sign out'}</button>}
          </p>
        </>
      )}

      <div className="hs-dock">
        <form className="hs-ask set-search" role="search" onSubmit={(e) => { e.preventDefault(); if (hits[0]) goTo(hits[0]); }}>
          <MagnifyingGlass size={20} weight="bold" className="hs-ask-mark" aria-hidden="true" />
          <label className="hs-sr" htmlFor="set-search">Search settings</label>
          <input id="set-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search settings" enterKeyHint="go" autoComplete="off" />
          {q && (
            <button type="button" className="hs-ib" onClick={() => setQ('')} aria-label="Clear search"><X size={18} weight="bold" aria-hidden="true" /></button>
          )}
        </form>
      </div>
    </div>
  );
}

const account = (ctx) => !!ctx.account?.on;
const signedInHere = (user) => !!(user && !user.screen);
const groupOf = (id) => (['account'].includes(id) ? 'Account' : ['household', 'screen'].includes(id) ? 'Household' : id === 'device' ? 'This device' : 'Connected');

function HitIcon({ hit }) {
  const C = hit.kind === 'sentence' ? Check : hit.id === 'look' ? PaintBrush : hit.id === 'edit' ? SquaresFour : PAGE_ICONS[hit.id] || House;
  return <span className="set-lead"><C size={20} weight="bold" /></span>;
}
const PAGE_ICONS = { account: UserCircle, household: Users, screen: Monitor, google: CalendarCheck, gaccounts: GoogleLogo, email: Envelope, notify: Bell, brain: Key, alexa: Microphone, usage: ChartBar, device: House };

/* ---------------------------------------------------------- sentences -- */

/**
 * The common choices, as sentences. Each underlined slot is a button that
 * opens its choices; the sentence rewrites itself around the answer.
 */
function Sentences({ ctx, quiet, flash }) {
  const { settings, setSettings, look, setLook, fridge } = ctx;
  const { theme, setTheme, night, setNight, hiveTheme } = useTheme();
  const mine = hiveTheme === 'classic'; // the original Hive follows light and dark too; the other themes leave it to the board
  const set = (k) => (v) => setSettings((s) => ({ ...s, [k]: v, ...(k === 'idle' ? { idleToBoard: v === 'board' } : {}) }));
  const line = (key, children) => <p key={key} data-line={key} className={flash === key ? 'flash' : ''}>{children}</p>;
  const p = quiet.prefs;
  const quietOn = p && Number.isInteger(p.quiet_start) && Number.isInteger(p.quiet_end);
  return (
    <>
      {line('start', <>Open Hive to <Slot label="What Hive opens to" value={settings.start} choices={START_CHOICES} onPick={set('start')} />.</>)}
      {setLook && line('home', <>Show <Slot label="What the home screen shows" value={homeStyle(look || {}, fridge)} choices={HOME_CHOICES} onPick={(v) => setLook((l) => ({ ...l, home: v }))} /> on the home screen.</>)}
      {line('idle', settings.idle === 'off'
        ? <>When nobody touches this screen, <Slot label="When nobody touches this screen" value="off" choices={IDLE_CHOICES} onPick={set('idle')} />.</>
        : <>When nobody touches this screen for a few minutes, show <Slot label="What shows when nobody touches this screen" value={settings.idle} choices={IDLE_CHOICES} onPick={set('idle')} />.</>)}
      {line('theme', theme === 'dark'
        ? <>Show {mine ? 'Hive' : 'the Fridge Board'} in <Slot label="Light or dark" value="dark" choices={THEME_CHOICES} onPick={setTheme} />.</>
        : <>Show {mine ? 'Hive' : 'the Fridge Board'} in <Slot label="Light or dark" value="light" choices={THEME_CHOICES} onPick={setTheme} />{night === null ? ' ' : ', going dark '}<Slot label="When to go dark at night" value={night === null ? 'none' : String(night)} choices={NIGHT_CHOICES} onPick={(v) => setNight(v === 'none' ? null : Number(v))} />.</>)}
      {p && line('quiet', quietOn
        ? <>Hold phone notifications from <Slot label="Hold notifications from" value={String(p.quiet_start)} disabled={quiet.busy}
            choices={[...QUIET_FROM.filter((h) => h !== p.quiet_end).map((h) => [String(h), hourText(h)]), ['off', 'never (send them any time)']]}
            onPick={(v) => quiet.save(v === 'off' ? { quiet_start: null, quiet_end: null } : { quiet_start: Number(v) })} /> until <Slot label="Hold notifications until" value={String(p.quiet_end)} disabled={quiet.busy}
            choices={QUIET_UNTIL.filter((h) => h !== p.quiet_start).map((h) => [String(h), hourText(h)])} onPick={(v) => quiet.save({ quiet_end: Number(v) })} />.</>
        : <>Send phone notifications <Slot label="When to send phone notifications" value="any" disabled={quiet.busy}
            choices={[['any', 'any time'], ['night', 'any time but 10 pm to 7 am']]} onPick={(v) => v === 'night' && quiet.save({ quiet_start: 22, quiet_end: 7 })} />.</>)}
      {quiet.err && <span className="set-line-err" role="alert">{quiet.err}</span>}
    </>
  );
}

/** Quiet hours for phone notifications, the same choices as the Phone notifications page. */
function useQuiet(on) {
  const [prefs, setPrefs] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    callApi('/api/notify/prefs').then((r) => { if (live && r.ok) setPrefs(r.data.prefs); });
    return () => { live = false; };
  }, [on]);
  const save = useCallback(async (next) => {
    setBusy(true); setErr('');
    const body = { ...prefs, ...next, time_zone: browserZone() || prefs?.time_zone };
    const r = await callApi('/api/notify/prefs', { method: 'POST', body });
    setBusy(false);
    if (r.ok) setPrefs(r.data.prefs);
    else setErr(r.data?.error || 'Hive couldn’t save that. Try again in a moment.');
  }, [prefs]);
  return { prefs, busy, err, save };
}

/**
 * One tappable word or phrase in a sentence. Opens a short list of choices
 * under it (arrow keys move, Escape closes); picking one rewrites the sentence.
 */
function Slot({ label, value, choices, onPick, disabled }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const btn = useRef(null);
  const text = choices.find(([v]) => v === value)?.[1] ?? value;
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    requestAnimationFrame(() => wrap.current?.querySelector('[aria-selected="true"], [role="option"]')?.focus());
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const choose = (v) => { setOpen(false); btn.current?.focus(); if (v !== value) onPick(v); };
  const keys = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); btn.current?.focus(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const opts = [...wrap.current.querySelectorAll('[role="option"]')];
    const i = opts.indexOf(document.activeElement);
    opts[(i + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length]?.focus();
  };
  return (
    <span className="set-slot-wrap" ref={wrap} onKeyDown={keys}>
      <button type="button" ref={btn} className="set-slot" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${text}`}
        disabled={disabled} onClick={() => setOpen((o) => !o)}>{text}</button>
      {open && (
        <span className="set-slot-menu" role="listbox" aria-label={label}>
          {choices.map(([v, t]) => (
            <button type="button" key={v} role="option" aria-selected={v === value} onClick={() => choose(v)}>
              <span>{t}</span>{v === value && <Check size={18} weight="bold" aria-hidden="true" />}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

function googleSummary(s) {
  if (s === undefined) return { tone: 'wait', short: 'Checking' };
  if (s?.failed) return { tone: 'warn', short: 'Can’t check' };
  if (!s?.connected) return { tone: 'off', short: 'Not connected' };
  const bad = [s.calendar, s.tasks].some((v) => v !== undefined && v !== true);
  return bad ? { tone: 'warn', short: 'Needs a look' } : { tone: 'ok', short: 'Connected' };
}

function Page({ id, ctx }) {
  if (id === 'account') return <AccountPage ctx={ctx} />;
  if (id === 'household') return <HouseholdPage ctx={ctx} />;
  if (id === 'screen') return <ScreenPage ctx={ctx} />;
  if (id === 'google') return <GooglePage ctx={ctx} />;
  if (id === 'gaccounts') return <GoogleAccountsPage loginEmail={ctx.user?.email || ''} />;
  if (id === 'email') return <EmailPage ctx={ctx} />;
  if (id === 'notify') return <NotifyPage />;
  if (id === 'brain') return <BrainPage ctx={ctx} />;
  if (id === 'alexa') return <AlexaPage />;
  if (id === 'usage') return <UsagePage />;
  if (id === 'device') return <DevicePage ctx={ctx} />;
  return null;
}

/* ------------------------------------------------------------ account -- */

function AccountPage({ ctx }) {
  const { user, recovering, onClose } = ctx;
  if (recovering && user) return <><PageHead title="New password" /><NewPassword /></>;
  if (!user) {
    return (
      <>
        <PageHead title="Sign in to Hive" intro="One account for Hive and every app in it. Already have an account in one of your apps? Sign in with that email and password." />
        {pendingJoinCode() && <p className="auth-msg" role="status">You&rsquo;ve been invited to a household. Sign in or create an account, then join it under Household.</p>}
        <SignedOut onDone={pendingJoinCode() ? () => ctx.go('household') : onClose} />
      </>
    );
  }
  if (user.screen) return <ScreenSignedIn ctx={ctx} />;
  return <You ctx={ctx} />;
}

function You({ ctx }) {
  const { user, name, setName, reloadHousehold } = ctx;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const { busy, run, Msg } = useRun();
  const save = async (e) => {
    e.preventDefault();
    const saved = await run(() => setMyName(draft));
    if (saved) { setName(saved); setDraft(saved); setEditing(false); reloadHousehold(); }
  };
  return (
    <>
      <div className="set-hero">
        <Cell name={name || user.email} me big />
        <div><h3>{name || 'Add your name'}</h3><p>{user.email}</p></div>
      </div>
      <Group label="Your name" foot="What your household sees in Hive, on the fridge board and in the apps.">
        {editing ? (
          <form className="set-item set-form" onSubmit={save}>
            <label className="set-field"><span className="sr-only">Your name</span>
              <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={60} autoComplete="name" autoFocus required />
            </label>
            <span className="row-actions">
              <button className="pill strong" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
              <button className="pill" type="button" disabled={busy} onClick={() => { setDraft(name); setEditing(false); }}>Cancel</button>
            </span>
          </form>
        ) : (
          <Row title={name || 'No name yet'}><button className="pill" onClick={() => { setDraft(name); setEditing(true); }}>{name ? 'Change' : 'Add'}</button></Row>
        )}
      </Group>
      <Msg />
      <Group label="Email" foot={user.verified ? null : 'Open the link we emailed you to confirm this address.'}>
        <Row title={user.email} value={<span className="set-status"><Dot tone={user.verified ? 'ok' : 'warn'} />{user.verified ? 'Confirmed' : 'Not confirmed'}</span>} />
        <Row title="Sign out of Hive" sub="On this device, in every Hive app"><button className="pill" onClick={() => signOut()}>Sign out</button></Row>
      </Group>
    </>
  );
}

function SignedOut({ onDone }) {
  const [mode, setMode] = useState('in'); // 'in' | 'new' | 'reset' | 'sent'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, run, setMsg, Msg } = useRun();
  const go = (m) => { setMode(m); setMsg({ text: '' }); };

  const submit = async (e) => {
    e.preventDefault();
    if (mode === 'in') { if ((await run(() => signInWithEmail(email, password).then(() => true))) === true) onDone(); }
    else if (mode === 'new') { const r = await run(() => createAccount(name, email, password)); if (r?.needsConfirm) go('sent'); }
    else if (await run(() => resetPassword(email).then(() => true))) setMsg({ text: `If ${email.trim()} has a Hive account, a link to reset the password is on its way.`, bad: false });
  };

  if (mode === 'sent') {
    return (
      <div className="confirm set-card">
        <h3>Check your email</h3>
        <p>We sent a link to <b>{email.trim()}</b>. Open it on this device to confirm it’s your address, and you’ll come back here signed in.</p>
        <Msg />
        <div className="confirm-row">
          <button className="link-btn" disabled={busy} onClick={async () => { if (await run(() => resendConfirmation(email).then(() => true))) setMsg({ text: 'Sent again. Check your spam folder too.', bad: false }); }}>Send the email again</button>
          <button className="link-btn" onClick={() => go('in')}>Back to sign in</button>
        </div>
      </div>
    );
  }

  return (
    <div className="set-card">
      {mode !== 'reset' && (
        <div className="seg" role="tablist" aria-label="Sign in or create an account">
          <button role="tab" aria-selected={mode === 'in'} onClick={() => go('in')}>Sign in</button>
          <button role="tab" aria-selected={mode === 'new'} onClick={() => go('new')}>Create account</button>
        </div>
      )}
      {mode === 'reset' && <h3 className="set-card-title">Reset your password</h3>}
      <form className="auth-form" onSubmit={submit}>
        {mode === 'new' && <label>Name<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>}
        <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" /></label>
        {mode !== 'reset' && (
          <label>Password<input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'new' ? 'new-password' : 'current-password'} /></label>
        )}
        <Msg />
        <button className="pill strong wide" type="submit" disabled={busy}>
          {busy ? 'One moment…' : mode === 'in' ? 'Sign in' : mode === 'new' ? 'Create account' : 'Send reset link'}
        </button>
        {mode === 'in' && <button type="button" className="link-btn" onClick={() => go('reset')}>Forgot your password?</button>}
        {mode === 'reset' && <button type="button" className="link-btn" onClick={() => go('in')}>Back to sign in</button>}
        {mode === 'new' && <p className="sheet-note">We’ll send a link to confirm your email.</p>}
      </form>
      {mode !== 'reset' && (
        <>
          <div className="or"><span>or</span></div>
          <button className="pill wide" disabled={busy} onClick={() => run(signInWithGoogle)}>Continue with Google</button>
        </>
      )}
    </div>
  );
}

function NewPassword() {
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const { busy, run, Msg } = useRun();
  if (done) return <p className="auth-msg" role="status">Password changed. You’re signed in.</p>;
  return (
    <form className="auth-form set-card" onSubmit={async (e) => { e.preventDefault(); if (await run(() => setNewPassword(password).then(() => true))) setDone(true); }}>
      <label>New password<input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></label>
      <Msg />
      <button className="pill strong wide" type="submit" disabled={busy}>{busy ? 'One moment…' : 'Save password'}</button>
    </form>
  );
}

/** This device is a household screen: signed in as the household, not as a person. */
function ScreenSignedIn({ ctx }) {
  const { user } = ctx;
  const [h, setH] = useState(undefined);
  useEffect(() => { myHousehold().then(setH).catch(() => setH(null)); }, []);
  return (
    <>
      <PageHead title={user.name || 'Household screen'} intro={h?.name ? `The ${h.name} household screen.` : 'A household screen.'} />
      <Group foot="The kitchen, the farm and chores are the household’s, so they show here. Nobody’s own calendar, tasks, trips or drinks do. An owner can remove this screen from their own Settings.">
        <Row title="Use it as yourself" sub="Stops being the household screen here, then you can sign in"><button className="pill" onClick={() => signOut()}>Stop</button></Row>
      </Group>
    </>
  );
}

/* ---------------------------------------------------------- household -- */

function HouseholdPage({ ctx }) {
  const { household: h, reloadHousehold: load } = ctx;
  const [name, setName] = useState('Our household');
  const [code, setCode] = useState(pendingJoinCode);
  const [invite, setInvite] = useState('');
  const [joining, setJoining] = useState(() => Boolean(pendingJoinCode()));
  const [copied, setCopied] = useState(false);
  const [partners, setPartners] = useState([]);
  const [open, setOpen] = useState(null); // member id whose actions are showing
  const [confirm, setConfirm] = useState(null); // { id, kind: 'remove' | 'partner' | 'leave' }
  const { busy, run, Msg } = useRun();
  const hid = h?.id;
  const loadPartners = useCallback(() => { if (hid) eventPartners(hid).then(setPartners).catch(() => setPartners([])); }, [hid]);
  useEffect(loadPartners, [loadPartners]);

  const join = async (e) => {
    e.preventDefault();
    const ok = await run(() => joinHousehold(code), householdMessage);
    if (ok) { forgetJoinCode(); setCode(''); setJoining(false); load(); }
  };
  const share = async () => {
    const link = joinLink(invite);
    const text = `Join our household in Hive: ${link} (or enter the code ${invite} in Hive, Settings, Household).`;
    try {
      if (navigator.share) { await navigator.share({ title: 'Join our household in Hive', text, url: link }); return; }
      await navigator.clipboard.writeText(link);
      setCopied(true); setTimeout(() => setCopied(false), 2500);
    } catch { /* cancelled */ }
  };
  const doConfirm = async () => {
    const c = confirm;
    await run(() => (c.kind === 'partner' ? makeEventPartner(h.id, c.id, true) : removeMember(h.id, c.id)), householdMessage);
    setConfirm(null); setOpen(null); load(); loadPartners();
  };
  const joinForm = (cta) => (
    <form className="auth-form" onSubmit={join}>
      <label>Household code<input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="off" placeholder="7F3K9Q2B" required /></label>
      <button className="pill strong wide" type="submit" disabled={busy}>{cta}</button>
    </form>
  );

  if (h === undefined) return <><PageHead title="Household" /><p className="sheet-note">Loading your household…</p></>;

  if (!h) {
    return (
      <>
        <PageHead title="Household" intro="The people you share Hive with: shopping, meals, chores, the farm and trips. Personal things, like your journal, stay yours." />
        {code && <div className="set-card"><h3 className="set-card-title">You&rsquo;ve been invited</h3>{joinForm('Join this household')}</div>}
        <div className="set-card">
          <h3 className="set-card-title">Start a household</h3>
          <form className="auth-form" onSubmit={async (e) => { e.preventDefault(); if (await run(() => createHousehold(name), householdMessage)) load(); }}>
            <label>Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></label>
            <button className={`pill wide ${code ? '' : 'strong'}`} type="submit" disabled={busy}>Start a household</button>
          </form>
        </div>
        {!code && <div className="set-card"><h3 className="set-card-title">Join one with its code</h3>{joinForm('Join')}</div>}
        <Msg />
      </>
    );
  }

  const owner = h.role === 'owner';
  const me = h.members.find((m) => m.me);
  const sheetNote = (c, who) => (c.kind === 'remove'
    ? `${who} leaves the household: shopping, meals, chores, the farm and trips. Their own things stay theirs.`
    : `${who} leaves the household but keeps planning every KitchenHub event with you, and nothing else.`);

  return (
    <>
      <PageHead title={h.name} intro="Shopping, meals, chores, the farm and trips are shared here. Personal things, like your journal, stay yours." />
      <Group label={`${h.members.length} ${h.members.length === 1 ? 'person' : 'people'}`}>
        {h.members.map((m) => {
          const canAct = owner && !m.me;
          const isOpen = open === m.id;
          return (
            <div className={`set-member ${isOpen ? 'open' : ''}`} key={m.id}>
              <Row lead={<Cell name={m.name} me={m.me} />} title={`${m.name}${m.me ? ' (you)' : ''}`} sub={m.email}
                value={m.role === 'owner' ? <span className="set-chip">Owner</span> : null}>
                {canAct && <button className="pill" aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? null : m.id); setConfirm(null); }}>{isOpen ? 'Close' : 'Manage'}</button>}
              </Row>
              {isOpen && (
                <div className="set-drawer">
                  {confirm?.id === m.id ? (
                    <>
                      <p>{sheetNote(confirm, m.name)}</p>
                      <span className="row-actions">
                        <button className="pill" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
                        <button className={`pill ${confirm.kind === 'remove' ? 'danger' : 'strong'}`} disabled={busy} onClick={doConfirm}>{confirm.kind === 'remove' ? `Remove ${m.name}` : 'Make event partner'}</button>
                      </span>
                    </>
                  ) : (
                    <span className="row-actions start">
                      <button className="pill" disabled={busy} onClick={() => setConfirm({ id: m.id, kind: 'partner' })}>Make event partner</button>
                      <button className="pill" disabled={busy} onClick={() => setConfirm({ id: m.id, kind: 'remove' })}>Remove from household</button>
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </Group>

      {owner && (
        <Group label="Invite someone" foot={invite ? 'The code doesn’t expire. Make a new one to stop this one working.' : 'They open the link, or enter the code in Hive under Settings, Household.'}>
          {invite ? (
            <div className="set-item set-invite">
              <span className="set-text"><small>Household code</small><b className="code-big">{invite}</b></span>
              <span className="row-actions">
                <button className="pill strong" onClick={share}>{copied ? 'Link copied' : 'Share link'}</button>
                <button className="pill" disabled={busy} onClick={async () => { const c = await run(() => newInviteCode(h.id), householdMessage); if (c) setInvite(c); }}>New code</button>
              </span>
            </div>
          ) : (
            <Row title="Household code" sub="Share it to add someone"><button className="pill" disabled={busy} onClick={async () => { const c = await run(() => inviteCode(h.id), householdMessage); if (c) setInvite(c); }}>Show code</button></Row>
          )}
        </Group>
      )}

      {partners.length > 0 && (
        <Group label="Event partners" foot="They plan every KitchenHub event with your household, and see nothing else.">
          {partners.map((p) => (
            <Row key={p.user_id} lead={<Cell name={p.name} />} title={p.name} sub={`${p.email}${p.can_edit ? '' : ', view only'}`}>
              {owner && <button className="pill" disabled={busy} onClick={async () => { await run(() => removeEventPartner(h.id, p.user_id), householdMessage); loadPartners(); }}>Remove</button>}
            </Row>
          ))}
        </Group>
      )}

      <Group label="Somewhere else">
        {joining ? (
          <div className="set-item set-form col">
            <p className="set-help">You&rsquo;ll move from {h.name} to the household whose code this is. Your own things, like your journal, come with you.</p>
            {joinForm('Join with this code')}
            <button className="link-btn" disabled={busy} onClick={() => { forgetJoinCode(); setCode(''); setJoining(false); }}>Cancel</button>
          </div>
        ) : (
          <Row title="Join another household" sub="With the code someone sent you"><button className="pill" onClick={() => setJoining(true)}>Enter code</button></Row>
        )}
        {!owner && me && (
          confirm?.kind === 'leave' ? (
            <div className="set-item set-form col">
              <p className="set-help">You stop sharing shopping, meals, chores, the farm and trips with {h.name}. Your own things stay yours.</p>
              <span className="row-actions">
                <button className="pill" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
                <button className="pill danger" disabled={busy} onClick={async () => { await run(() => removeMember(h.id, me.id), householdMessage); setConfirm(null); load(); }}>Leave {h.name}</button>
              </span>
            </div>
          ) : <Row title="Leave household"><button className="pill" onClick={() => setConfirm({ kind: 'leave' })}>Leave</button></Row>
        )}
      </Group>
      <Msg />
    </>
  );
}

/* ------------------------------------------------- household screen -- */

const SHARES = [
  ['google', 'Calendar and Google Tasks'],
  ['learnleaf', 'LearnLeaf tasks'],
  ['wander', 'Trips from Wander'],
];

function ScreenPage({ ctx }) {
  const { user, household: h, reloadHousehold } = ctx;
  return (
    <>
      <PageHead title="Household screen" intro="A shared device, like the fridge tablet, signed in as the household: the kitchen, the farm and chores, and nobody’s own calendar, tasks, trips or drinks." />
      {user && <ShareOnScreen user={user} />}
      {h && <Screens h={h} onChange={reloadHousehold} />}
      <BecomeScreen signedIn={Boolean(user)} />
    </>
  );
}

/** What of mine the household screen shows beside everyone else's. Off until I turn it on. */
function ShareOnScreen({ user }) {
  const [share, setShare] = useState(user.share || {});
  const { busy, run, Msg } = useRun();
  const flip = async (key) => {
    const next = await run(() => setScreenShare(key, !share[key]));
    if (next) setShare(next);
  };
  return (
    <>
      <Group label="Your things on it" foot="Shown with your initial. Anyone in the kitchen can see the screen, so each person chooses. Drinks are always there to add to.">
        {SHARES.map(([key, label]) => (
          <label className="set-item" key={key}>
            <span className="set-text"><b>{label}</b></span>
            <input type="checkbox" className="switch-input" role="switch" checked={!!share[key]} disabled={busy} onChange={() => flip(key)} />
          </label>
        ))}
      </Group>
      <Msg />
    </>
  );
}

/** Owner: the household's screens, and a code to add one. */
function Screens({ h, onChange }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('Kitchen screen');
  const [made, setMade] = useState(null); // { code, expiresAt }
  const [confirm, setConfirm] = useState(null);
  const [theming, setTheming] = useState(null); // the screen whose theme is being picked
  const { busy, run, Msg } = useRun();
  if (h.role !== 'owner' && !h.screens.length) return null;
  const owner = h.role === 'owner';
  const left = made ? Math.max(0, Math.round((made.expiresAt - Date.now()) / 60000)) : 0;
  return (
    <>
      <Group label={`${h.name}’s screens`}>
        {h.screens.map((s) => (
          confirm === s.id ? (
            <div className="set-item set-form col" key={s.id}>
              <p className="set-help"><b>{s.name}</b> is signed out straight away and shows nothing until it&rsquo;s set up again with a new code.</p>
              <span className="row-actions">
                <button className="pill" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
                <button className="pill danger" disabled={busy} onClick={async () => { await run(() => removeScreen(s.id), householdMessage); setConfirm(null); onChange(); }}>Remove {s.name}</button>
              </span>
            </div>
          ) : theming === s.id ? (
            <ScreenTheme key={s.id} screen={s} onDone={() => setTheming(null)} />
          ) : (
            <Row key={s.id} icon="screen" title={s.name} sub={`Signed in as ${h.name}`} className={owner ? 'has-actions' : ''}>
              {owner && <button className="pill" disabled={busy} onClick={() => setTheming(s.id)}>Theme</button>}
              {owner && <button className="pill" disabled={busy} onClick={async () => { const r = await run(() => screenCode(h.id, s.name, s.id), householdMessage); if (r) { setAdding(false); setMade({ ...r, name: s.name }); } }}>New code</button>}
              {owner && <button className="pill" disabled={busy} onClick={() => setConfirm(s.id)}>Remove</button>}
            </Row>
          )
        ))}
        {!h.screens.length && <Row title="No screens yet" sub="Add one for the tablet on the fridge" />}
        {owner && (made ? (
          <div className="set-item set-form col">
            <p className="set-help">{made.name ? <>New code for <b>{made.name}</b>: it keeps its name and settings, and only needs this code to sign in again. </> : null}On the screen, open Hive, then Settings, Household screen, and enter this code. It works once, for {left || 'less than a'} minute{left === 1 ? '' : 's'}.</p>
            <b className="code-big set-code">{showCode(made.code)}</b>
            <button className="pill wide" onClick={() => { setMade(null); setAdding(false); onChange(); }}>Done</button>
          </div>
        ) : adding ? (
          <form className="set-item set-form col" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => screenCode(h.id, name), householdMessage); if (r) setMade(r); }}>
            <div className="auth-form"><label>Name it<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required /></label></div>
            <span className="row-actions">
              <button type="button" className="pill" onClick={() => setAdding(false)}>Cancel</button>
              <button className="pill strong" type="submit" disabled={busy}>Make a code</button>
            </span>
          </form>
        ) : (
          <button className="set-item set-go add" onClick={() => setAdding(true)}><span className="set-plus" aria-hidden="true">+</span><span className="set-text"><b>Add a household screen</b></span></button>
        ))}
      </Group>
      <Msg />
    </>
  );
}

/** Owner: what one screen wears, picked from here. It changes over within a minute. */
function ScreenTheme({ screen, onDone }) {
  const [theme, setTheme] = useState(undefined); // undefined: still asking; null: never picked here
  const [said, setSaid] = useState('');
  const { busy, run, Msg } = useRun();
  useEffect(() => {
    let live = true;
    screenTheme(screen.id).then((t) => { if (live) setTheme(t); }, () => { if (live) setTheme(null); });
    return () => { live = false; };
  }, [screen.id]);
  const pick = async (id) => {
    const was = theme;
    setTheme(id); setSaid('');
    const done = await run(() => screenTheme(screen.id, id), householdMessage);
    if (done) setSaid(`${screen.name} changes within a minute.`); else setTheme(was);
  };
  return (
    <div className="set-item set-form col">
      <p className="set-help"><b>{screen.name}</b> can wear the original Hive or a painted world.</p>
      <ThemePicker value={theme} only={TV_THEMES} busy={busy || theme === undefined} onPick={pick} />
      <p className="set-help" role="status">{said}</p>
      <Msg />
      <button className="pill wide" onClick={onDone}>Done</button>
    </div>
  );
}

/** On the device that should be the screen: enter the code an owner made. */
function BecomeScreen({ signedIn = false }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [done, setDone] = useState('');
  const { busy, run, Msg } = useRun();
  return (
    <Group label="This device" foot={signedIn ? 'You’ll be signed out here, and only here.' : 'An owner makes the code in their own Hive, under Settings, Household screen.'}>
      {done ? (
        <Row title={`This device is now ${done}`} sub="Signed in as the household" />
      ) : open ? (
        <form className="set-item set-form col" onSubmit={async (e) => { e.preventDefault(); const n = await run(() => pairAsScreen(code), householdMessage); if (n) setDone(n); }}>
          <div className="auth-form"><label>Screen code<input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="off" placeholder="ABCD-EF23" required /></label></div>
          <Msg />
          <span className="row-actions">
            <button type="button" className="pill" onClick={() => setOpen(false)}>Cancel</button>
            <button className="pill strong" type="submit" disabled={busy}>{busy ? 'Setting up…' : 'Make this the household screen'}</button>
          </span>
        </form>
      ) : (
        <Row title="Make this device a household screen" sub="With a code from an owner"><button className="pill" onClick={() => setOpen(true)}>Enter code</button></Row>
      )}
    </Group>
  );
}

/* ------------------------------------------------------------- google -- */

function GooglePage({ ctx }) {
  const { google: s, reloadGoogle } = ctx;
  const [note, setNote] = useState(() => takeGoogleResult());
  const { busy, run, Msg } = useRun();
  useEffect(() => {
    const on = () => { setNote(takeGoogleResult()); reloadGoogle(); };
    window.addEventListener(GOOGLE_CHANGED, on);
    return () => window.removeEventListener(GOOGLE_CHANGED, on);
  }, [reloadGoogle]);
  const sum = googleSummary(s);
  const parts = s?.connected ? [['Calendar', s.calendar], ['Tasks', s.tasks]] : [];
  return (
    <>
      <PageHead title="Google Calendar & Tasks" intro="Your calendar and Google Tasks on your board and widgets. Connect once; it stays connected." />
      <div className={`set-state ${sum.tone}`} role="status">
        <Dot tone={sum.tone} />
        <span className="set-text">
          <b>{s === undefined ? 'Checking with Google…' : sum.short}</b>
          <small>{s === undefined ? 'One moment.' : s.failed ? `Couldn’t check: ${s.reason}` : s.connected ? (sum.tone === 'ok' ? 'Calendar and tasks are coming through.' : 'Google is holding something back. See below.') : 'Nothing from Google shows yet.'}</small>
        </span>
        <button className={`pill ${s?.connected && sum.tone === 'ok' ? '' : 'strong'}`} disabled={busy || s === undefined}
          onClick={() => run(() => connectGoogle({ gmail: s?.inbox === true || s?.gmail === true }), (e) => (e.code === 'signed_out' ? e.message : authMessage(e)))}>
          {busy ? 'Opening Google…' : s?.connected ? 'Reconnect' : 'Connect Google'}
        </button>
      </div>
      {note && <p className={`auth-msg ${note.ok ? '' : 'bad'}`} role={note.ok ? 'status' : 'alert'}>{note.message}</p>}
      <Msg />
      {parts.length > 0 && (
        <Group label="What Google shares">
          {parts.map(([n, v]) => (
            <Row key={n} title={n} sub={v === true || v === undefined ? null : v}
              value={<span className="set-status"><Dot tone={v === true || v === undefined ? 'ok' : 'warn'} />{v === true || v === undefined ? 'Working' : 'Not shared'}</span>} />
          ))}
        </Group>
      )}
    </>
  );
}

/* ------------------------------------------------ linked Google accounts -- */

/** What Google's round trip left in the address (?gaccounts=…), read once and cleared. */
function takeAccountsReturn() {
  if (typeof window === 'undefined') return null;
  const q = new URLSearchParams(window.location.search);
  const how = q.get('gaccounts');
  if (!how) return null;
  const out = { how, why: q.get('why'), code: q.get('fcode'), state: q.get('fstate') };
  ['gaccounts', 'why', 'fcode', 'fstate'].forEach((k) => q.delete(k));
  const rest = q.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`);
  return out;
}

/**
 * Any number of Google accounts for Calendar and Tasks (netlify/lib/googleAccounts.mjs).
 * Each has a switch for whether the household sees it (off until you turn it
 * on), and its own Calendar and Tasks switches. The page never holds a token.
 */
function GoogleAccountsPage({ loginEmail = '' }) {
  const [state, setState] = useState({ loading: true });
  const [note, setNote] = useState(null);
  const [working, setWorking] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const back = useRef(takeAccountsReturn());
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  const load = useCallback(async () => {
    const r = await callApi('/api/google/accounts');
    if (live.current) setState(r.ok ? { loading: false, accounts: r.data.accounts } : { loading: false, error: r.data?.error || 'Hive couldn’t load your Google accounts. Try again.' });
  }, []);
  useEffect(() => {
    const r = back.current;
    back.current = null;
    if (!r) { load(); return; }
    if (r.how === 'canceled') setNote({ ok: false, text: 'Nothing connected: Google’s screen was closed.' });
    else if (r.how === 'error') setNote({ ok: false, text: r.why || 'Couldn’t connect that account. Try again.' });
    if (r.how !== 'finish') { load(); return; }
    callApi('/api/google/accounts/finish', { method: 'POST', body: { code: r.code, state: r.state } }).then((res) => {
      if (!live.current) return;
      setNote(res.ok ? { ok: true, text: `${res.data.email} is linked.` } : { ok: false, text: res.data?.error || 'Couldn’t connect that account. Try again.' });
      load();
    });
  }, [load]);

  const connect = async (hint) => {
    setWorking('connect');
    const r = await linkGoogle(hint);
    if (r.ok) return;
    setWorking(null);
    setNote({ ok: false, text: r.error });
  };
  const change = async (a, patch) => {
    setWorking(a.id);
    setState((st) => ({ ...st, accounts: st.accounts.map((x) => (x.id === a.id ? { ...x, ...patch } : x)) })); // show it now; undone below if Hive says no
    const r = await callApi(`/api/google/accounts/${a.id}`, { method: 'PATCH', body: patch });
    setWorking(null);
    if (!r.ok) { setNote({ ok: false, text: r.data?.error || 'Hive couldn’t change that. Try again.' }); load(); }
  };
  const remove = async (a) => {
    setConfirm(null);
    setWorking(a.id);
    const r = await callApi(`/api/google/accounts/${a.id}`, { method: 'DELETE' });
    setWorking(null);
    setNote(r.ok ? { ok: true, text: `${a.email} is unlinked, and Google was told to forget it.` } : { ok: false, text: r.data?.error || 'Hive couldn’t remove that. Try again.' });
    load();
  };

  const accounts = state.accounts || [];
  const needs = accounts.filter((a) => a.status === 'reconnect');
  const offer = state.loading || state.error ? '' : loginToOffer(accounts, loginEmail);
  return (
    <>
      <PageHead title="Linked Google accounts" intro="Link as many Google accounts as you like. Every tool in Hive that uses Google (Calendar, Tasks, Notes) shares this one list, so an account you add here is there everywhere. Hive keeps each link going on its own. You choose, account by account, whether your household sees it." />
      {note && <p className={`auth-msg ${note.ok ? '' : 'bad'}`} role={note.ok ? 'status' : 'alert'}>{note.text}</p>}
      {state.error && <p className="auth-msg bad" role="alert">{state.error}</p>}
      {offer && (
        <div className="set-state" role="status">
          <Dot tone="ok" />
          <span className="set-text"><b>Link {offer}</b><small>It’s the account you sign in to Hive with. Link it once and Calendar, Tasks and Notes all use it.</small></span>
          <button className="pill strong" disabled={working === 'connect'} onClick={() => connect(offer)}>Link it</button>
        </div>
      )}
      {needs.length > 0 && (
        <div className="set-state warn" role="status">
          <Dot tone="warn" />
          <span className="set-text"><b>{needs.length === 1 ? `${needs[0].email} needs linking again` : `${needs.length} accounts need linking again`}</b><small>Google stopped accepting {needs.length === 1 ? 'it' : 'them'}. Link again to pick up where it left off.</small></span>
          <button className="pill strong" disabled={working === 'connect'} onClick={() => connect(needs[0].email)}>Link again</button>
        </div>
      )}
      <Group label={state.loading ? 'Loading…' : accounts.length ? 'Accounts' : null} foot="Google asks for Calendar (to read and add events) and Tasks. Hive only ever uses them for the pages and tools you open.">
        {!state.loading && accounts.length === 0 && !state.error && <Row title="No Google accounts yet" sub="Link one to bring its calendar and tasks into Hive." />}
        {accounts.map((a) => (
          <div className="set-item set-draft" key={a.id}>
            <span className="set-text">
              <b><i className="set-dot" style={{ background: ACCOUNT_COLORS[a.color] || ACCOUNT_COLORS.sky }} aria-hidden="true" /> {a.email}</b>
              <small>{a.status === 'ok' ? (a.last_ok_at ? `Working. Checked ${when(a.last_ok_at)}.` : 'Working.') : 'Needs linking again.'}</small>
              <label className="set-sub">
                <input type="checkbox" className="switch-input" role="switch" checked={a.share_household} disabled={working === a.id} onChange={(e) => change(a, { share_household: e.target.checked })} />
                <span>Household can see this account</span>
              </label>
              <label className="set-sub">
                <input type="checkbox" className="switch-input" role="switch" checked={a.calendar_on} disabled={working === a.id} onChange={(e) => change(a, { calendar_on: e.target.checked })} />
                <span>Use its calendar</span>
              </label>
              <label className="set-sub">
                <input type="checkbox" className="switch-input" role="switch" checked={a.tasks_on} disabled={working === a.id} onChange={(e) => change(a, { tasks_on: e.target.checked })} />
                <span>Use its tasks</span>
              </label>
            </span>
            <span className="row-actions">
              {confirm === a.id
                ? <><button className="pill" onClick={() => setConfirm(null)}>Keep</button><button className="pill strong" disabled={working === a.id} onClick={() => remove(a)}>Unlink</button></>
                : <button className="pill" disabled={working === a.id} onClick={() => setConfirm(a.id)}>Unlink</button>}
            </span>
          </div>
        ))}
      </Group>
      <Group>
        <Row title="Link another Google account" sub="You'll choose the account on Google's screen.">
          <button className="pill strong" disabled={working === 'connect' || state.loading} onClick={() => connect()}>{working === 'connect' ? 'Opening Google…' : 'Link account'}</button>
        </Row>
      </Group>
    </>
  );
}

/* -------------------------------------------------------------- email -- */

const when = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
};
const TOOL_APP = { kitchen_add_inventory: 'KitchenHub', wander_add_travel: 'Wander', wander_add_stay: 'Wander', wander_create_trip: 'Wander', wander_change: 'Wander' };

/**
 * Email to drafts (netlify/lib/inbox.mjs): every half hour Hive reads new
 * order, receipt and booking emails in this person's Gmail (read only) and
 * turns them into drafts: groceries to put away in KitchenHub, flights and
 * hotels for Wander. Nothing changes in an app until it's approved here.
 */
function EmailPage({ ctx }) {
  const { google: g } = ctx;
  const [state, setState] = useState(undefined); // { watch, drafts }; null when Hive couldn't answer
  const [why, setWhy] = useState('');
  const [done, setDone] = useState({}); // draft id → { ok, text }
  const [working, setWorking] = useState(null);
  const { busy, run, setMsg, Msg } = useRun();
  const load = useCallback(async () => {
    const r = await callApi('/api/inbox');
    if (r.ok) setState(r.data); else { setState(null); setWhy(r.data?.error || 'Hive couldn’t be reached. Try again in a moment.'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const gmail = Boolean(g?.connected && g.gmail === true);
  const w = state?.watch;
  const on = Boolean(gmail && w?.enabled);
  const tone = state === undefined || g === undefined ? 'wait' : on ? (w.last_error ? 'warn' : 'ok') : 'off';
  const title = state === undefined || g === undefined ? 'Checking…' : on ? 'On' : gmail ? 'Paused' : 'Off';
  const detail = state === undefined || g === undefined ? 'One moment.'
    : on ? (w.last_error ? `The last check didn’t finish: ${w.last_error}` : w.last_run_at ? `Checks every half hour. Last checked ${when(w.last_run_at)}.` : 'Checks every half hour. The first check is on its way.')
    : gmail ? 'Gmail is connected, but Hive isn’t reading it.'
    : 'Hive needs to read your Gmail first. It only ever reads; it never sends, deletes or marks anything.';

  const connect = () => run(() => connectGoogle({ gmail: true }), (e) => (e.code === 'signed_out' ? e.message : authMessage(e)));
  const flip = (enabled) => run(async () => {
    const r = await callApi('/api/inbox', { method: 'POST', body: { enabled } });
    if (!r.ok) throw new Error(r.data?.error || 'Hive couldn’t change it. Try again.');
    setState((st) => ({ ...st, watch: r.data.watch }));
  }, (e) => e.message);
  const check = () => run(async () => {
    const r = await callApi('/api/inbox/check', { method: 'POST' });
    if (!r.ok || !r.data?.started) throw new Error(r.data?.error || 'Hive couldn’t start a check. Try again in a minute.');
    setMsg({ text: 'Checking now. New drafts show up here, and on your phone, in a minute or two.', bad: false });
  }, (e) => e.message);
  const act = async (id, action) => {
    setWorking(id);
    const r = await callApi(`/api/inbox/drafts/${id}`, { method: 'POST', body: { action } });
    setWorking(null);
    setDone((d) => ({ ...d, [id]: r.ok ? { ok: true, text: action === 'dismiss' ? 'Dismissed.' : r.data.message } : { ok: false, text: r.data?.error || 'Hive couldn’t be reached. Try again.' } }));
  };

  const drafts = state?.drafts || [];
  return (
    <>
      <PageHead title="Email to drafts" intro="Order and booking emails become drafts: groceries to put away in KitchenHub, flights and hotels for Wander. Nothing changes until you approve it." />
      <div className={`set-state ${tone}`} role="status">
        <Dot tone={tone} />
        <span className="set-text"><b>{title}</b><small>{detail}</small>{gmail && g.gmailAddress && <small>Reading {g.gmailAddress}</small>}</span>
        {state !== undefined && g !== undefined && (
          !gmail ? <button className="pill strong" disabled={busy || !g?.connected && g?.failed} onClick={connect}>{busy ? 'Opening Google…' : g?.connected ? 'Add Gmail' : 'Connect Gmail'}</button>
          : on ? <button className="pill" disabled={busy} onClick={check}>{busy ? 'Starting…' : 'Check now'}</button>
          : <button className="pill strong" disabled={busy || state === null} onClick={() => flip(true)}>Switch on</button>
        )}
      </div>
      <Msg />
      {state === null && <p className="auth-msg bad" role="alert">{why}</p>}
      {state && (
        <Group label="Waiting for you" foot={drafts.length ? 'Drafts from email wait a week, then drop off.' : null}>
          {drafts.length === 0 && <Row title="Nothing waiting" sub={on ? 'New drafts land here, and your phone lets you know.' : 'Switch it on and drafts land here.'} />}
          {drafts.map((d) => {
            const out = done[d.id];
            return (
              <div className="set-item set-draft" key={d.id}>
                <span className="set-text">
                  <b>{TOOL_APP[d.tool] || 'Hive'}</b>
                  <small>From an email, {when(d.created_at)}</small>
                  <span className="set-draft-body">{d.summary}</span>
                  {out && <span className={`auth-msg ${out.ok ? '' : 'bad'}`} role={out.ok ? 'status' : 'alert'}>{out.text}</span>}
                </span>
                {!out?.ok && (
                  <span className="row-actions">
                    <button className="pill" disabled={working === d.id} onClick={() => act(d.id, 'dismiss')}>Dismiss</button>
                    <button className="pill strong" disabled={working === d.id} onClick={() => act(d.id, 'approve')}>{working === d.id ? 'Working…' : 'Approve'}</button>
                  </span>
                )}
              </div>
            );
          })}
        </Group>
      )}
      {on && (
        <Group label="Reading">
          <label className="set-item">
            <span className="set-text"><b>Read my order and booking emails</b><small>Only receipts, orders and bookings from the last ten days.</small></span>
            <input type="checkbox" className="switch-input" role="switch" checked disabled={busy} onChange={() => flip(false)} />
          </label>
        </Group>
      )}
    </>
  );
}

/* ------------------------------------------------------------- notify -- */

/**
 * Phone notifications through the free ntfy app (netlify/lib/notify.mjs).
 * The topic is this person's alone and works like a password on ntfy's
 * public server, so it is only shown here, to them, and only when asked.
 */
function NotifyPage() {
  const [sub, setSub] = useState(undefined); // undefined: loading; null: not available
  const [why, setWhy] = useState('');
  const [copied, setCopied] = useState(false);
  const [tested, setTested] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    callApi('/api/notify/me').then((r) => { if (r.ok) setSub(r.data); else { setSub(null); setWhy(r.data?.error || 'Hive couldn’t be reached. Try again in a moment.'); } });
  }, []);
  const copy = async () => { try { await navigator.clipboard.writeText(sub.topic); setCopied(true); } catch { setCopied(false); } };
  const test = async () => {
    setBusy(true);
    const r = await callApi('/api/notify/test', { method: 'POST' });
    setBusy(false);
    setTested(r.ok && r.data?.sent ? { ok: true, text: 'Sent. It should be on your phone in a few seconds.' }
      : { ok: false, text: r.data?.error || 'ntfy didn’t take it. Try again in a minute.' });
  };
  return (
    <>
      <PageHead title="Phone notifications" intro="Messages, reminders and household news on your phone, with the free ntfy app. They only say what happened; the details stay in Hive." />
      {sub === undefined && <p className="sheet-note">Loading…</p>}
      {sub === null && <p className="auth-msg bad" role="alert">{why}</p>}
      {sub && (
        <>
          <ol className="set-steps">
            <li>
              <b>Install ntfy on your phone</b>
              <span className="row-actions start">
                <a className="pill" href="https://apps.apple.com/app/ntfy/id1625396347" target="_blank" rel="noreferrer">iPhone</a>
                <a className="pill" href="https://play.google.com/store/apps/details?id=io.heckel.ntfy" target="_blank" rel="noreferrer">Android</a>
              </span>
            </li>
            <li>
              <b>Subscribe to your topic</b>
              <small>On that phone, tap Open in ntfy, then Subscribe. Or in ntfy tap +, paste your topic, and Subscribe.</small>
              <span className="row-actions start">
                <a className="pill strong" href={sub.app}>Open in ntfy</a>
                <button className="pill" onClick={copy}>{copied ? 'Copied' : 'Copy your topic'}</button>
              </span>
            </li>
            <li>
              <b>Send yourself a test</b>
              <span className="row-actions start"><button className="pill" disabled={busy} onClick={test}>{busy ? 'Sending…' : 'Send a test'}</button></span>
              {tested && <p className={`auth-msg ${tested.ok ? '' : 'bad'}`} role={tested.ok ? 'status' : 'alert'}>{tested.text}</p>}
            </li>
          </ol>
          <p className="set-warn">Your topic works like a password: anyone who has it can read your notifications. Keep it to yourself, and don&rsquo;t paste it into chats.</p>
          <NotifyChoices />
          <AppKeys />
        </>
      )}
    </>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
/** The browser's zone when it is a plain IANA name Hive takes, else null (keep what's saved). */
const browserZone = () => {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return /^[A-Za-z0-9_+-]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(tz || '') ? tz : null;
  } catch { return null; }
};

/**
 * Which apps may notify you, and quiet hours (netlify/lib/notifyCenter.mjs).
 * Every app shares the one topic above. Reminders that can wait come in one
 * 9 AM batch; anything during quiet hours waits until they end.
 */
function NotifyChoices() {
  const [state, setState] = useState(undefined); // undefined: loading; null: couldn't read
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { callApi('/api/notify/prefs').then((r) => setState(r.ok ? r.data : null)); }, []);
  if (state === undefined) return <p className="sheet-note">Loading…</p>;
  if (state === null) return <p className="auth-msg bad" role="alert">Hive couldn&rsquo;t load your notification choices. Try again in a moment.</p>;
  const { prefs, apps } = state;
  const quietOn = Number.isInteger(prefs.quiet_start) && Number.isInteger(prefs.quiet_end);
  const save = async (next) => {
    setBusy(true); setErr('');
    const body = { ...prefs, ...next, time_zone: browserZone() || prefs.time_zone };
    const r = await callApi('/api/notify/prefs', { method: 'POST', body });
    setBusy(false);
    if (r.ok) setState((s) => ({ ...s, prefs: r.data.prefs }));
    else setErr(r.data?.error || 'Hive couldn’t save that. Try again in a moment.');
  };
  const flipApp = (id) => save({ apps_off: prefs.apps_off.includes(id) ? prefs.apps_off.filter((a) => a !== id) : [...prefs.apps_off, id] });
  return (
    <>
      <Group label="Quiet hours" foot="Anything that arrives in quiet hours waits until they end. Reminders that can wait come together in one notification at 9 AM.">
        <label className="set-item">
          <span className="set-text"><b>Hold notifications overnight</b><small>{quietOn ? `${hourLabel(prefs.quiet_start)} to ${hourLabel(prefs.quiet_end)}` : 'Off'}</small></span>
          <input type="checkbox" className="switch-input" role="switch" checked={quietOn} disabled={busy}
            onChange={() => save(quietOn ? { quiet_start: null, quiet_end: null } : { quiet_start: 22, quiet_end: 7 })} />
        </label>
        {quietOn && (
          <>
            <label className="set-item">
              <span className="set-text"><b>From</b></span>
              <select value={prefs.quiet_start} disabled={busy} onChange={(e) => save({ quiet_start: Number(e.target.value) })}>
                {HOURS.filter((h) => h !== prefs.quiet_end).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select>
            </label>
            <label className="set-item">
              <span className="set-text"><b>Until</b></span>
              <select value={prefs.quiet_end} disabled={busy} onChange={(e) => save({ quiet_end: Number(e.target.value) })}>
                {HOURS.filter((h) => h !== prefs.quiet_start).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select>
            </label>
          </>
        )}
      </Group>
      <Group label="Apps that can notify you">
        {apps.map((a) => (
          <label className="set-item" key={a.id}>
            <span className="set-text"><b>{a.name}</b></span>
            <input type="checkbox" className="switch-input" role="switch" checked={!prefs.apps_off.includes(a.id)} disabled={busy} onChange={() => flipApp(a.id)} />
          </label>
        ))}
      </Group>
      {err && <p className="auth-msg bad" role="alert">{err}</p>}
    </>
  );
}

/**
 * Keys Hive makes for apps that send it notifications (MADE_KEYS in
 * netlify/functions/notify.mjs). Household owners only. The key goes straight
 * to the clipboard and is never shown, so it can't end up in a screenshot.
 */
const MADE_KEY_APPS = [
  { id: 'ticketbooth', name: 'Ticket Booth', where: 'In its Apps Script, open Project Settings, then Script properties, and add HIVE_NOTIFY_KEY with this as the value.' },
  { id: 'cattlegraph', name: 'Cattle crawl board', where: 'In Netlify, open the cattle-registrations project, then Environment variables, and add HIVE_NOTIFY_KEY with this as the value.' },
];

function AppKeys() {
  const [owner, setOwner] = useState(false);
  const [done, setDone] = useState(null); // { id, ok, text }
  useEffect(() => { myHousehold().then((h) => setOwner(h?.role === 'owner')).catch(() => setOwner(false)); }, []);
  if (!owner) return null;
  const copyKey = async (a) => {
    setDone(null);
    const r = await callApi(`/api/notify/app-key?app=${a.id}`);
    if (!r.ok) return setDone({ id: a.id, ok: false, text: r.data?.error || 'Hive couldn’t get that key. Try again in a moment.' });
    try {
      await navigator.clipboard.writeText(r.data.key);
      setDone({ id: a.id, ok: true, text: 'Copied. Paste it into the app, then copy something else so it leaves your clipboard.' });
    } catch {
      setDone({ id: a.id, ok: false, text: 'Your browser blocked the clipboard. Try again from Hive in a browser tab.' });
    }
  };
  return (
    <Group label="App keys" foot="Each key lets that app send notifications through Hive. Treat it like a password: paste it only where the steps say, never into a chat.">
      {MADE_KEY_APPS.map((a) => (
        <div className="set-item" key={a.id}>
          <span className="set-text"><b>{a.name}</b><small>{a.where}</small>
            {done?.id === a.id && <span className={`auth-msg ${done.ok ? '' : 'bad'}`} role={done.ok ? 'status' : 'alert'}>{done.text}</span>}
          </span>
          <button className="pill" onClick={() => copyKey(a)}>Copy key</button>
        </div>
      ))}
    </Group>
  );
}

/* -------------------------------------------------------------- usage -- */

/**
 * Usage tracking for Insights (public/hive-track.js): on for everyone unless
 * they turn it off here. Off also forgets what was kept.
 */
function UsagePage() {
  const [on, setOn] = useState(undefined); // undefined: loading; null: couldn't check
  const [forgot, setForgot] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { usageOn().then((r) => setOn(r.ok ? r.data.on : null)); }, []);
  const flip = async () => {
    setBusy(true); setForgot(null);
    const r = await setUsageOn(!on);
    setBusy(false);
    if (r.ok) setOn(r.data.on);
  };
  const wipe = async () => {
    setBusy(true);
    const r = await forgetUsage();
    setBusy(false);
    setForgot(r.ok ? `Forgotten: ${r.data.deleted} ${r.data.deleted === 1 ? 'action' : 'actions'}.` : 'Hive couldn’t do that just now. Try again in a moment.');
  };
  return (
    <>
      <PageHead title="Help improve the apps" intro="Hive and its apps note which screens you open, what you tap and where you get stuck, so they can be made easier to use. Never what you type, and nothing inside your journal or drink and caffeine logs." />
      {on === undefined && <p className="sheet-note">Loading…</p>}
      {on === null && <p className="auth-msg bad" role="alert">Hive couldn&rsquo;t check this just now. Try again in a moment.</p>}
      {typeof on === 'boolean' && (
        <Group foot="Turning it off also forgets everything already noted about you. What's kept is cleared after 90 days either way.">
          <label className="set-item">
            <span className="set-text"><b>Note how I use the apps</b><small>{on ? 'On' : 'Off'}</small></span>
            <input type="checkbox" className="switch-input" role="switch" checked={on} disabled={busy} onChange={flip} />
          </label>
          {on && <Row title="Forget what's been noted so far"><button className="pill" disabled={busy} onClick={wipe}>Forget</button></Row>}
        </Group>
      )}
      {forgot && <p className="auth-msg" role="status">{forgot}</p>}
    </>
  );
}

/* -------------------------------------------------------------- brain -- */

/**
 * Hive Brain keys: each computer, cloud environment or agent that reports
 * what it is doing gets its own. Shown once when made; revoke one and only
 * that reporter stops.
 */
function BrainPage({ ctx }) {
  const { keys, reloadKeys: load } = ctx;
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState('My computer');
  const [made, setMade] = useState(null);
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const { busy, run, Msg } = useRun();
  const command = made ? `muster hooks install --key ${made}` : '';
  const copy = async () => { try { await navigator.clipboard.writeText(command); setCopied(true); } catch { setCopied(false); } };
  const when = (t) => (t ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : null);
  return (
    <>
      <PageHead title="Brain keys" intro="Each computer or agent that tells Hive Brain what it’s working on gets its own key. A key can only add what you’re doing; it can’t read anything." />
      {made && (
        <div className="set-card set-reveal" role="status">
          <h3 className="set-card-title">Copy this now. It won&rsquo;t be shown again.</h3>
          <p className="set-help">On the computer, run:</p>
          <code className="set-command">{command}</code>
          <span className="row-actions start">
            <button className="pill strong" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
            <button className="pill" onClick={() => { setMade(null); setAdding(false); setCopied(false); load(); }}>Done</button>
          </span>
          <p className="set-help">For cloud sessions, add the key as MUSTER_BRAIN_KEY in the cloud environment&rsquo;s variables instead.</p>
        </div>
      )}
      <Group label="Your keys">
        {keys === undefined && <Row title="Loading…" />}
        {keys?.map((k) => (
          confirm === k.hash ? (
            <div className="set-item set-form col" key={k.hash}>
              <p className="set-help"><b>{k.label}</b> stops reporting straight away. Everything it already reported stays.</p>
              <span className="row-actions">
                <button className="pill" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
                <button className="pill danger" disabled={busy} onClick={async () => { await run(() => revokeBrainKey(k.hash)); setConfirm(null); load(); }}>Revoke key</button>
              </span>
            </div>
          ) : (
            <Row key={k.hash} icon="key" title={k.label} sub={k.last_used_at ? `Last reported ${when(k.last_used_at)}` : `Made ${when(k.created_at)}, not used yet`}>
              <button className="pill" disabled={busy} onClick={() => setConfirm(k.hash)}>Revoke</button>
            </Row>
          )
        ))}
        {keys?.length === 0 && !made && <Row title="No keys yet" sub="Make one for each computer that runs Claude" />}
        {!made && (adding ? (
          <form className="set-item set-form col" onSubmit={async (e) => { e.preventDefault(); const k = await run(() => makeBrainKey(label)); if (k) setMade(k); }}>
            <div className="auth-form"><label>What it&rsquo;s for<input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} required autoFocus /></label></div>
            <span className="row-actions">
              <button type="button" className="pill" onClick={() => setAdding(false)}>Cancel</button>
              <button className="pill strong" type="submit" disabled={busy}>Make key</button>
            </span>
          </form>
        ) : (
          <button className="set-item set-go add" onClick={() => setAdding(true)}><span className="set-plus" aria-hidden="true">+</span><span className="set-text"><b>Make a brain key</b></span></button>
        ))}
      </Group>
      <Msg />
    </>
  );
}

/* -------------------------------------------------------------- alexa -- */

/**
 * Alexa voice: say "Alexa, ask ranch hive to link my voice" (it needs a voice
 * profile in the Alexa app with Personalize skills on), type the six digits
 * the Echo reads out, and that voice then acts as you. Without it an Echo
 * answers as the household.
 */
const alexaMessage = (e) => {
  const t = String(e?.message || '');
  if (/^That code/.test(t)) return t;
  if (/too many tries/i.test(t)) return 'Too many tries. Wait ten minutes, then ask the Echo for a new code.';
  return authMessage(e);
};

function AlexaPage() {
  const [code, setCode] = useState('');
  const [linked, setLinked] = useState(undefined);
  const [confirm, setConfirm] = useState(false);
  const { busy, run, Msg } = useRun();
  const load = () => alexaVoices().then(setLinked, () => setLinked(null));
  useEffect(() => { load(); }, []);
  const digits = code.replace(/\D/g, '');
  return (
    <>
      <PageHead title="Alexa voice" intro="An Echo answers as the household by default. Link your voice and it answers as you, with your tasks and lists. Journal and other personal apps never open by voice." />
      <Group label="Link your voice">
        <form className="set-item set-form col" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => linkAlexaVoice(digits), alexaMessage); if (r) { setCode(''); load(); } }}>
          <p className="set-help">Say &ldquo;Alexa, ask ranch hive to link my voice.&rdquo; The Echo reads out six digits. Type them here within ten minutes.</p>
          <div className="auth-form">
            <label>Code from the Echo
              <input value={code} onChange={(e) => setCode(e.target.value.slice(0, 12))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" maxLength={12} required />
            </label>
          </div>
          <span className="row-actions">
            <button className="pill strong" type="submit" disabled={busy || digits.length !== 6}>Link my voice</button>
          </span>
        </form>
      </Group>
      <Group label="Linked">
        {linked === undefined && <Row title="Loading…" />}
        {linked === 0 && <Row title="No voice linked" sub="Echoes answer as the household" />}
        {linked > 0 && (confirm ? (
          <div className="set-item set-form col">
            <p className="set-help">Echoes go back to answering you as the household.</p>
            <span className="row-actions">
              <button className="pill" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
              <button className="pill danger" disabled={busy} onClick={async () => { await run(() => unlinkAlexaVoices()); setConfirm(false); load(); }}>Unlink</button>
            </span>
          </div>
        ) : (
          <Row title={`${linked} ${linked === 1 ? 'voice' : 'voices'} linked to you`} sub="Or say: Alexa, ask ranch hive to forget my voice">
            <button className="pill" disabled={busy} onClick={() => setConfirm(true)}>Unlink</button>
          </Row>
        ))}
      </Group>
      <Msg />
    </>
  );
}

/* ------------------------------------------------------------- device -- */

function DevicePage({ ctx }) {
  const { settings, setSettings, onResetLayout, onLook, onEdit } = ctx;
  const { theme, setTheme, night, setNight, hiveTheme } = useTheme();
  const mine = hiveTheme === 'classic'; // the original Hive follows light and dark too; the other themes leave it to the board
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <PageHead title="Home screen" intro="These stay on this device." />
      <Group>
        <Row title="Theme & home screen" sub="Fifteen themes, wallpapers, icons, dock, badges, the clock screen" onClick={onLook} />
        <Row title="Edit home screen" sub="Or press and hold any empty space" onClick={onEdit} />
      </Group>
      <Group label="Behavior">
        <label className="set-item">
          <span className="set-text"><b>Opens to</b><small>On the fridge tablet, Fridge Board keeps it working like before</small></span>
          <select value={settings.start} onChange={(e) => setSettings((s) => ({ ...s, start: e.target.value }))}>
            <option value="home">Home screen</option>
            <option value="board">Fridge Board</option>
            <option value="clock">Clock screen</option>
          </select>
        </label>
        <label className="set-item">
          <span className="set-text"><b>When left alone</b><small>After 2 minutes on the home screen, or 15 in an app</small></span>
          <select value={settings.idle} onChange={(e) => setSettings((s) => ({ ...s, idle: e.target.value, idleToBoard: e.target.value === 'board' }))}>
            <option value="board">Fridge Board</option>
            <option value="clock">Clock screen</option>
            <option value="off">Stay put</option>
          </select>
        </label>
        <div className="set-item">
          <span className="set-text"><b>Light or dark</b><small>{mine ? 'For Hive and the Fridge Board' : 'For the Fridge Board. Your theme has its own light'}</small></span>
          <span className="seg" role="radiogroup" aria-label="Light or dark">
            <button role="radio" aria-checked={theme === 'light'} onClick={() => setTheme('light')}>Light</button>
            <button role="radio" aria-checked={theme === 'dark'} onClick={() => setTheme('dark')}>Dark</button>
          </span>
        </div>
        {theme === 'light' && (
          <label className="set-item">
            <span className="set-text"><b>Dark at night</b><small>Until 6 AM, on this device</small></span>
            <select value={night === null ? 'none' : String(night)} onChange={(e) => setNight(e.target.value === 'none' ? null : Number(e.target.value))}>
              {NIGHT_CHOICES.map(([v]) => <option key={v} value={v}>{v === 'none' ? 'Never' : `From ${hourText(Number(v))}`}</option>)}
            </select>
          </label>
        )}
      </Group>
      <Group foot="The layout is saved on this device for now. It follows your account once Hive sign-in is ready.">
        {confirm ? (
          <div className="set-item set-form col">
            <p className="set-help">Apps and widgets go back to where Hive first put them. Your theme and wallpaper stay.</p>
            <span className="row-actions">
              <button className="pill" onClick={() => setConfirm(false)}>Cancel</button>
              <button className="pill danger" onClick={() => { onResetLayout(); setConfirm(false); }}>Reset layout</button>
            </span>
          </div>
        ) : <Row title="Reset home screen layout"><button className="pill" onClick={() => setConfirm(true)}>Reset</button></Row>}
      </Group>
    </>
  );
}
