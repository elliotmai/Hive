import { Component, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight, ArrowSquareOut, ArrowsClockwise, Briefcase, Check, Copy, DownloadSimple, EnvelopeSimple, FileArrowUp, FileText, LockKey, MagnifyingGlass, Plus, Prohibit, ThumbsUp, Trash, Warning, X,
} from '@phosphor-icons/react';
import '@/styles/jobs.css';
import { idToken } from './account';
import { LANES, PICKABLE, SOURCE_NAME, STAGE_NAME, STEPS, dropStatus, fitName, funnel, isLive, nextLane, nextUp, perWeek, portalGaps, stats, stepOf, toList } from './jobsModel';
import { AppShell, DetailSheet, Module, Row, useListView } from './shell';

/**
 * Job Search: personal, built into Hive. Each person sees only their own
 * (netlify/functions/jobs.mjs runs everything as them). It reads their job
 * alert emails and the job boards of companies they name, scores roles
 * against what they want, pings their phone, prepares application packets,
 * and tracks every application and its history.
 *
 * The whole view sits in [data-private] (Hive.jsx), so usage tracking never
 * names what's tapped here.
 */
const TABS = [
  { id: 'pipeline', name: 'Applications' },
  { id: 'matches', name: 'Matches' },
  { id: 'overview', name: 'Overview' },
  { id: 'profile', name: 'Profile' },
  { id: 'settings', name: 'Settings' },
];

/** A file's bytes as base64, or '' when it can't be read (for instance an iCloud file not yet downloaded). */
async function fileData(file) {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  } catch { return ''; }
}

async function api(path, { method = 'GET', body } = {}) {
  const token = await idToken();
  if (!token) return { ok: false, status: 401, data: { error: 'Sign in to Hive first.' } };
  try {
    const res = await fetch(`/api/jobs${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
  } catch {
    return { ok: false, status: 0, data: { error: 'Can’t reach Hive right now.' } };
  }
}

const when = (iso) => {
  if (!iso) return '';
  const d = new Date(String(iso).length === 10 ? `${iso}T12:00:00` : iso);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
};
const ago = (iso) => {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} minutes ago`;
  const h = Math.round(mins / 60);
  return h < 36 ? `${h} hour${h === 1 ? '' : 's'} ago` : when(iso);
};

/** What the page knows about the person's skills, so a gap on a tailored resume can be answered where it shows. */
const SkillsCtx = createContext({ skills: [], save: async () => false, busy: false });

/** Keeps a crash in one screen from blanking Job Search, and logs what it was (the message stays in the console, never sent anywhere). */
class JobsBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error, info) { console.error('[jobs] screen crashed:', error?.message, info?.componentStack?.split('\n').slice(0, 4).join(' | ')); }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="job"><p className="job-err" role="alert">Job Search hit a snag. <button type="button" className="job-link" onClick={() => window.location.reload()}>Reload</button></p></div>;
  }
}

export function Jobs(props) {
  return <JobsBoundary><JobsScreen {...props} /></JobsBoundary>;
}

function JobsScreen({ onHome, signedIn }) {
  const [tab, setTab] = useState('pipeline');
  const [state, setState] = useState({ loading: true });
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(null);
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const list = useListView('jobs');
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  const load = useCallback(async () => {
    const r = await api('');
    if (!live.current) return;
    setState(r.ok ? { loading: false, ...r.data } : { loading: false, error: r.data?.error || 'Job Search couldn’t load. Try again.' });
  }, []);
  useEffect(() => { if (signedIn) load(); }, [signedIn, load]);

  const scanning = state.last?.status === 'running';
  useEffect(() => {
    if (!scanning) return undefined;
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, [scanning, load]);
  // An application whose packet is being written fills in on its own.
  const writing = (state.applications || []).some((a) => a.status === 'preparing' && !a.packet && Date.now() - Date.parse(a.created_at) < 4 * 60000);
  useEffect(() => {
    if (!writing) return undefined;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [writing, load]);

  // Resumes being read and tailored resumes being built fill in on their own.
  const working = (state.resumes || []).some((r) => r.status === 'reading')
    || (state.applications || []).some((a) => ['queued', 'running'].includes(a.tailor?.status))
    || (state.pdfs || []).some((p) => p.status === 'reading');
  useEffect(() => {
    if (!working) return undefined;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [working, load]);

  // First visit: no profile yet, so start there.
  useEffect(() => { if (!state.loading && !state.error && !state.profile) setTab('profile'); }, [state.loading, state.error, state.profile]);

  const profile = state.profile;
  const listings = useMemo(() => state.listings || [], [state.listings]);
  const applications = useMemo(() => state.applications || [], [state.applications]);
  const events = useMemo(() => state.events || [], [state.events]);
  const byListing = useMemo(() => new Map(listings.map((l) => [l.id, l])), [listings]);
  const numbers = useMemo(() => stats(applications, events, listings, profile?.min_score ?? 70), [applications, events, listings, profile?.min_score]);
  const fresh = listings.filter((l) => l.status === 'new' && l.score != null && l.score >= (profile?.min_score ?? 70));
  const gaps = useMemo(() => portalGaps(applications, state.vault || []), [applications, state.vault]);

  const flash = (r, okText, badText) => setNote(r.ok ? { ok: true, text: okText } : { ok: false, text: r.data?.error || badText });

  const scan = async () => {
    setBusy('scan');
    const r = await api('/scan', { method: 'POST' });
    setBusy(null);
    if (!r.ok) flash(r, '', 'Couldn’t start the scan.');
    load();
  };
  const decide = async (l, decision) => {
    setState((s) => ({ ...s, listings: (s.listings || []).map((x) => (x.id === l.id ? { ...x, status: decision } : x)) }));
    const r = await api(`/listings/${l.id}`, { method: 'POST', body: { decision } });
    if (!r.ok) flash(r, '', 'Couldn’t save that.');
    else if (decision === 'interested') setNote({ ok: true, text: `${l.title} at ${l.company} is in Applications. Hive is writing the packet.` });
    load();
  };
  const [portalFor, setPortalFor] = useState('');
  const openPortal = (name) => { setOpen(null); setPortalFor(name); setTab('settings'); };
  const company = async (action, name, url) => {
    setBusy('company');
    const r = await api('/companies', { method: 'POST', body: { action, name, url } });
    setBusy(null);
    if (!r.ok) flash(r, '', 'Couldn’t do that.');
    else if (action === 'refresh') setNote({ ok: true, text: 'Looking for more companies. They show up in Profile in a minute or two.' });
    load();
  };
  const answerSkills = async (answers) => {
    setBusy('skills');
    const r = await api('/skills', { method: 'POST', body: { answers } });
    setBusy(null);
    flash(r, 'Saved. Hive will score your matches again with these.', 'Couldn’t save those answers.');
    load();
    return r.ok;
  };
  const saveProfile = async (body) => {
    setBusy('profile');
    const r = await api('/profile', { method: 'PUT', body });
    setBusy(null);
    flash(r, 'Saved. Hive will look for these roles on the next scan.', 'Couldn’t save your profile.');
    if (r.ok) { load(); return null; }
    return r.data?.error || 'Couldn’t save your profile.';
  };
  /** Moves an application to a stage at once (the card jumps lanes), then saves; `undo` offers the way back. */
  const move = async (a, status, { undo = false } = {}) => {
    if (!status || status === a.status) return;
    const was = a.status;
    setState((s) => ({ ...s, applications: (s.applications || []).map((x) => (x.id === a.id ? { ...x, status, assumed_from: null } : x)) }));
    const r = await api(`/applications/${a.id}`, { method: 'PATCH', body: { status } });
    if (!r.ok) flash(r, '', 'Couldn’t move it.');
    else setNote({ ok: true, text: `${a.company}: ${STAGE_NAME[status].toLowerCase()}.`, undo: undo ? () => move({ ...a, status }, was) : null });
    load();
  };
  const patch = async (a, body) => {
    const r = await api(`/applications/${a.id}`, { method: 'PATCH', body });
    flash(r, 'Saved.', 'Couldn’t save that.');
    load();
    return r.ok;
  };
  const remove = async (a) => {
    const r = await api(`/applications/${a.id}`, { method: 'DELETE' });
    flash(r, `${a.company} is removed.`, 'Couldn’t remove it.');
    setOpen(null);
    load();
  };
  const addApp = async (body) => {
    const r = await api('/applications', { method: 'POST', body });
    if (r.ok) { setNote({ ok: true, text: `${body.company} is added.` }); load(); return null; }
    return r.data?.error || 'Couldn’t add it.';
  };
  const uploadResume = async (file) => {
    if (!file) return 'Choose a file.';
    if (file.size > 3 * 1024 * 1024) return 'That file is over 3 MB. Save it again without images.';
    const data = await fileData(file);
    if (!data) return 'Couldn’t read that file. If it lives in iCloud or Google Drive, open it in Files first so it’s downloaded, then try again.';
    const r = await api('/resumes', { method: 'POST', body: { filename: file.name, data } });
    if (r.ok) { setNote({ ok: true, text: r.data?.status === 'reading' ? `${file.name} is added. Hive is reading it.` : `${file.name} is added.` }); load(); return null; }
    return r.data?.error || 'Couldn’t add that resume.';
  };
  const delResume = async (f) => {
    const r = await api(`/resumes/${f.id}`, { method: 'DELETE' });
    flash(r, `${f.name} is deleted.`, 'Couldn’t delete it.');
    load();
  };
  const tailor = async (a) => {
    const r = await api(`/applications/${a.id}/tailor`, { method: 'POST' });
    if (!r.ok) flash(r, '', 'Couldn’t start the resume.');
    load();
  };
  const download = async (fileId, name) => {
    const token = await idToken();
    try {
      const res = await fetch(`/api/jobs/files/${fileId}`, { headers: { authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error('bad');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = name || 'resume';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch { setNote({ ok: false, text: 'Couldn’t download that file. Try again.' }); }
  };
  const addLogin = async (body) => {
    const r = await api('/vault', { method: 'POST', body });
    if (r.ok) { setNote({ ok: true, text: `Login for ${body.company} is stored and sealed.` }); load(); return null; }
    return r.data?.error || 'Couldn’t store it.';
  };
  const importLogins = async (file) => {
    if (!file) return 'Choose a file.';
    if (file.size > 5 * 1024 * 1024) return 'That file is over 5 MB.';
    const data = await fileData(file);
    if (!data) return 'Couldn’t read that file. If it lives in iCloud or Google Drive, open it in Files first so it’s downloaded, then try again.';
    const r = await api('/vault-import', { method: 'POST', body: { data } });
    if (r.ok) { setNote({ ok: true, text: `Sealed ${r.data.stored} logins for ${r.data.companies} companies. Add your username to each one you use.` }); load(); return null; }
    return r.data?.error || 'Couldn’t import that.';
  };
  const delLogin = async (v) => {
    const r = await api(`/vault/${v.id}`, { method: 'DELETE' });
    flash(r, `Login for ${v.company} is deleted.`, 'Couldn’t delete it.');
    load();
  };

  const ready = !state.loading && !state.error && signedIn;
  const current = applications.find((a) => a.id === open);
  const fab = !ready ? undefined
    : tab === 'pipeline' ? { icon: Plus, label: 'Add an application you found', onClick: () => setAdding(true) }
    : undefined;
  return (
    <SkillsCtx.Provider value={{ skills: profile?.skills || [], save: answerSkills, busy: busy === 'skills' }}>
    <AppShell app="jobs" onHome={onHome} className="jobs-shell"
      list={ready && tab === 'pipeline' && applications.length ? { ...list, objectLabel: 'Lanes' } : undefined}
      ask={{ placeholder: 'Ask about your job search' }} fab={fab}>
      <div className="job">
        <nav className="job-sections" aria-label="Job Search sections">
          {TABS.map((t) => (
            <button key={t.id} type="button" aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
              {t.name}
              {t.id === 'matches' && fresh.length > 0 && <span className="job-count job-num">{fresh.length}</span>}
            </button>
          ))}
        </nav>

        <div className={`job-page${tab === 'pipeline' ? ' is-wide' : ''}`}>
          {note && (
            <div className={`job-note ${note.ok ? 'is-ok' : 'is-bad'}`} role="status">
              {note.ok ? <Check weight="bold" aria-hidden="true" /> : <Warning weight="bold" aria-hidden="true" />}
              <span>{note.text}</span>
              {note.undo && <button type="button" className="job-undo" onClick={() => { const u = note.undo; setNote(null); u(); }}>Undo</button>}
              <button type="button" onClick={() => setNote(null)} aria-label="Dismiss"><X weight="bold" aria-hidden="true" /></button>
            </div>
          )}
          {scanning && (
            <div className="job-scanning" role="status">
              <ArrowsClockwise weight="bold" className="job-spin" aria-hidden="true" />
              <div><b>Looking for roles</b><span>Reading your job emails and your companies’ boards. This usually takes a few minutes; you can leave and come back.</span></div>
            </div>
          )}

          {!signedIn && <Empty title="Sign in to Hive to use Job Search">It reads your own email and keeps your resume, so it needs to know it’s you.</Empty>}
          {signedIn && state.loading && <LanesLoading />}
          {signedIn && state.error && <Empty title="Job Search couldn’t load" action={<button type="button" className="job-btn" onClick={load}>Try again</button>}>{state.error}</Empty>}

          {ready && tab === 'overview' && (
            <Overview profile={profile} numbers={numbers} applications={applications} events={events} listings={listings} last={state.last}
              onTab={setTab} onOpen={(id) => { setTab('pipeline'); setOpen(id); }} onScan={scan} busy={busy} scanning={scanning} gaps={gaps} onPortal={openPortal} />
          )}
          {ready && tab === 'matches' && <Matches listings={listings} profile={profile} hidden={state.hidden} onDecide={decide} onScan={scan} scanning={scanning} onTab={setTab} onSkills={answerSkills} skillBusy={busy === 'skills'} />}
          {ready && tab === 'pipeline' && (
            <Pipeline applications={applications} byListing={byListing} gaps={gaps} asList={list.on} onOpen={setOpen} onMove={move} onAdd={() => setAdding(true)} onTab={setTab} />
          )}
          {ready && tab === 'profile' && <Profile profile={profile} resumes={state.resumes || []} onSkills={answerSkills} skillBusy={busy === 'skills'} busy={busy === 'profile'} onCompany={company} companyBusy={busy === 'company' || scanning} onSave={saveProfile} onUpload={uploadResume} onDelResume={delResume} onDownload={download} />}
          {ready && tab === 'settings' && (
            <Settings profile={profile} last={state.last} mailAccounts={state.mailAccounts} sources={state.sources || []} vault={state.vault || []} busy={busy} scanning={scanning}
              onSave={saveProfile} onScan={scan} portalFor={portalFor} onPortalUsed={() => setPortalFor('')} onAddLogin={addLogin} onDelLogin={delLogin} onImportLogins={importLogins} />
          )}
        </div>
      </div>
    </AppShell>
    {ready && current && (
      <Dossier key={current.id} app={current} listing={byListing.get(current.listing_id)} resumes={state.resumes || []} pdf={(state.pdfs || []).find((p) => p.application_id === current.id)}
        events={events.filter((e) => e.application_id === current.id)} gap={gaps.find((g) => g.company === current.company)}
        onClose={() => setOpen(null)} onMove={move} onPatch={patch} onRemove={remove} onTailor={tailor} onDownload={download} onPortal={openPortal} />
    )}
    {adding && (
      <DetailSheet app="jobs" title="Add an application" status="One you found or sent on your own" onClose={() => setAdding(false)}>
        <AddApp onAdd={async (b) => { const err = await addApp(b); if (!err) setAdding(false); return err; }} />
      </DetailSheet>
    )}
    </SkillsCtx.Provider>
  );
}

function Empty({ title, children, action }) {
  return <div className="job-empty"><h2>{title}</h2>{children ? <p>{children}</p> : null}{action}</div>;
}

/** The first load: the lanes' shape, so nothing jumps when the cards arrive. */
function LanesLoading() {
  return (
    <div className="job-lanes" aria-busy="true" aria-label="Loading your applications">
      {LANES.slice(0, 4).map((l) => (
        <section key={l.id} className={`job-lane is-${l.id} is-loading`}>
          <h3 className="job-lane-head"><span>{l.name}</span></h3>
          <div className="job-lane-cards"><i /><i /></div>
        </section>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ Overview -- */

function Overview({ profile, numbers, applications, events, listings, last, onTab, onOpen, onScan, busy, scanning, gaps, onPortal }) {
  const todo = nextUp({ applications, listings, profile });
  const steps = funnel(applications);
  const weeks = perWeek(applications, 8);
  const top = Math.max(1, ...weeks.map((w) => w.n));
  const byApp = useMemo(() => new Map(applications.map((a) => [a.id, a])), [applications]);
  const recent = events.slice(0, 8);
  const nothing = !applications.length && !listings.length;

  if (nothing) {
    return (
      <Empty title="Nothing found yet"
        action={<button type="button" className="job-btn is-primary" onClick={onScan} disabled={busy === 'scan' || scanning}><MagnifyingGlass weight="bold" aria-hidden="true" />Look for roles now</button>}>
        {profile ? 'Hive scans every morning. Start the first one now and it will list roles that fit, and track any applications it finds in your email.' : 'Tell Hive what you’re looking for in Profile, and it will start looking.'}
      </Empty>
    );
  }
  return (
    <>
      <section className="job-lede" aria-label="Where things stand">
        <p>
          <b className="job-num">{numbers.conversations}</b> in conversation, <b className="job-num">{numbers.waiting}</b> waiting to hear back,{' '}
          <b className="job-num">{numbers.newMatches}</b> new {numbers.newMatches === 1 ? 'match' : 'matches'}.
        </p>
        {last?.finished_at && <small>Last looked {ago(last.finished_at)}.</small>}
      </section>

      {gaps.length > 0 && (
        <section className="job-next" aria-label="Portal details needed">
          <h2>Hive can’t watch these yet</h2>
          <p className="job-hint">Add each company’s application portal link and login so Hive can keep track of it. Hive tells you about any status change it finds.</p>
          <ul>
            {gaps.slice(0, 6).map((g) => (
              <li key={g.company}>
                <button type="button" className="is-ask" onClick={() => onPortal(g.company)}>{g.company}: add the portal {g.missing === 'login' ? 'link and login' : 'link'}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {todo.length > 0 && (
        <section className="job-next" aria-label="Next up">
          <h2>Next up</h2>
          <ul>
            {todo.map((t) => (
              <li key={t.id}>
                <button type="button" className={`is-${t.kind}`} onClick={() => (t.app ? onOpen(t.app) : onTab('matches'))}>{t.text}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="job-stats" aria-label="Numbers">
        <Stat n={numbers.sent} label="Applied" />
        <Stat n={numbers.rate == null ? '–' : `${numbers.rate}%`} label="Heard back" />
        <Stat n={numbers.medianWait == null ? '–' : `${numbers.medianWait} d`} label="Typical wait" />
        <Stat n={numbers.offers} label="Offers" />
      </section>

      <div className="job-grid">
        <section aria-label="Funnel">
          <h2>How far they get</h2>
          <ol className="job-funnel">
            {steps.map((s) => (
              <li key={s.id} style={{ '--w': `${steps[0].n ? Math.max(4, (s.n / steps[0].n) * 100) : 4}%` }}>
                <span>{s.name}</span><i aria-hidden="true" /><b className="job-num">{s.n}</b>
              </li>
            ))}
          </ol>
        </section>
        <section aria-label="Applications per week">
          <h2>Applications per week</h2>
          <div className="job-weeks" role="img" aria-label={`Applications sent each week, the last eight weeks: ${weeks.map((w) => w.n).join(', ')}`}>
            {weeks.map((w) => (
              <div key={w.start} className="job-week" title={`Week of ${when(w.start)}: ${w.n}`}>
                <i style={{ '--h': `${(w.n / top) * 100}%` }} /><span className="job-num">{w.n || ''}</span><small>{when(w.start).replace(/ \d{4}$/, '')}</small>
              </div>
            ))}
          </div>
        </section>
      </div>

      {recent.length > 0 && (
        <section aria-label="Recent activity">
          <h2>Recent activity</h2>
          <ul className="job-activity">
            {recent.map((e) => {
              const a = byApp.get(e.application_id);
              return (
                <li key={e.id}>
                  <span className="job-date">{when(e.happened_on)}</span>
                  <button type="button" onClick={() => a && onOpen(a.id)}>{a?.company || 'An application'}</button>
                  <span className={`job-stage is-${e.status}`}>{STAGE_NAME[e.status] || e.status}</span>
                  {e.source === 'email' && <EnvelopeSimple weight="bold" aria-label="From your email" />}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

const Stat = ({ n, label }) => <div className="job-stat"><b className="job-num">{n}</b><span>{label}</span></div>;

/* ------------------------------------------------------------- Matches -- */

function Matches({ listings, profile, hidden, onDecide, onScan, scanning, onTab, onSkills, skillBusy }) {
  const [show, setShow] = useState('new');
  const [lane, setLane] = useState('job');
  const [q, setQ] = useState('');
  const contractN = listings.filter((l) => l.kind === 'contract' && l.status === 'new').length;
  const bar = profile?.min_score ?? 70;
  // New shows only roles that score at or above your bar (or aren't scored yet); the rest wait under Everything.
  const clears = (l) => l.status !== 'new' || l.score == null || l.score >= bar;
  const shown = listings.filter((l) => (l.kind === 'contract' ? 'contract' : 'job') === lane).filter((l) => (show === 'all' ? true : l.status === show && (show !== 'new' || clears(l))))
    .filter((l) => !q.trim() || `${l.title} ${l.company} ${l.location || ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const inLane = listings.filter((l) => (l.kind === 'contract' ? 'contract' : 'job') === lane);
  const counts = { new: inLane.filter((l) => l.status === 'new' && clears(l)).length, interested: inLane.filter((l) => l.status === 'interested').length };

  return (
    <>
      {!!profile?.skill_asks?.length && <SkillQuestions asks={profile.skill_asks} onSave={onSkills} busy={skillBusy} />}
      <div className="job-chips job-lanes" role="group" aria-label="Kind of work">
        <button type="button" aria-pressed={lane === 'job'} onClick={() => setLane('job')}>Jobs</button>
        <button type="button" aria-pressed={lane === 'contract'} onClick={() => setLane('contract')}>Contract and freelance{contractN ? ` ${contractN}` : ''}</button>
      </div>
      {lane === 'contract' && <ContractPlatforms />}
      <div className="job-bar">
        <button type="button" className="job-btn is-primary" onClick={onScan} disabled={scanning || !profile} aria-describedby="job-look-why">
          <ArrowsClockwise weight="bold" aria-hidden="true" />{scanning ? 'Looking…' : 'Look again'}
        </button>
        <span id="job-look-why" className="job-sr">{scanning ? 'Hive is already looking.' : !profile ? 'Fill in Profile first.' : 'Reads your email, company boards and job sites now.'}</span>
        <div className="job-chips" role="group" aria-label="Show">
          {[['new', `New ${counts.new}`], ['interested', `Interested ${counts.interested}`], ['all', 'Everything']].map(([id, name]) => (
            <button key={id} type="button" aria-pressed={show === id} onClick={() => setShow(id)}>{name}</button>
          ))}
        </div>
        <label className="job-search"><MagnifyingGlass weight="bold" aria-hidden="true" /><span className="job-sr">Search roles</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search roles" />
        </label>
      </div>
      {!shown.length && (
        <Empty title={q ? 'No roles match that search' : show === 'new' ? 'No new matches' : 'Nothing here yet'}
          action={!q && <button type="button" className="job-btn" onClick={onScan} disabled={scanning}><ArrowsClockwise weight="bold" aria-hidden="true" />Look again</button>}>
          {q ? 'Try a shorter search, or clear it to see every role.' : profile ? 'Hive checks every morning and pings your phone when something fits. Widen your titles or add companies in Profile to see more.' : 'Fill in Profile first.'}
          {!q && !profile && <button type="button" className="job-link" onClick={() => onTab('profile')}> Open Profile</button>}
        </Empty>
      )}
      {!!hidden?.total && (
        <details className="job-hidden">
          <summary>Hidden by your rules ({hidden.total})</summary>
          <ul>{hidden.reasons.map((r) => <li key={r.why}><b className="job-num">{r.n}</b> {r.why}</li>)}</ul>
        </details>
      )}
      <ul className="job-cards">
        {shown.map((l) => (
          <li key={l.id} className={`job-card${l.status === 'skipped' ? ' is-skipped' : ''}${l.url ? ' has-link' : ''}`}>
            <div className={`job-score${l.score == null ? ' is-none' : l.score >= bar ? ' is-high' : ''}`} aria-label={l.score == null ? 'Not scored' : `${l.score} out of 100, ${fitName(l.score)}`}>
              <b className="job-num">{l.score ?? '–'}</b><small>{l.score == null ? 'unscored' : fitName(l.score)}</small>
            </div>
            <div className="job-card-main">
              <h3>{l.url ? <a className="job-card-link" href={l.url} target="_blank" rel="noopener noreferrer">{l.title}<span className="job-sr"> (opens the posting)</span></a> : l.title}</h3>
              <p className="job-card-co">{l.company}{l.location ? ` · ${l.location}` : ''}{l.salary_text ? ` · ${l.salary_text}` : ''}</p>
              {l.reason && <p className="job-reason">{l.reason}</p>}
              <small>Found {when(l.found_at)} via {SOURCE_NAME[l.source] || l.source}</small>
            </div>
            <div className="job-card-actions">
              {l.url && <a className="job-btn is-quiet" href={l.url} target="_blank" rel="noopener noreferrer"><ArrowSquareOut weight="bold" aria-hidden="true" />Posting</a>}
              {l.status === 'new' && (
                <>
                  <button type="button" className="job-btn is-primary" onClick={() => onDecide(l, 'interested')}><ThumbsUp weight="bold" aria-hidden="true" />Interested</button>
                  <button type="button" className="job-btn" onClick={() => onDecide(l, 'skipped')}><Prohibit weight="bold" aria-hidden="true" />Skip</button>
                </>
              )}
              {l.status === 'interested' && <span className="job-flag"><Check weight="bold" aria-hidden="true" />In Applications</span>}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

/* ------------------------------------------------------------ Pipeline -- */

/** The fit Hive gave the role behind an application, when it came from a match. */
const fitOf = (a, byListing) => byListing.get(a.listing_id)?.score ?? null;

/**
 * Drag a card between lanes. A mouse drags as soon as it moves; a finger
 * presses and holds first (so a swipe still scrolls the lanes). The card's
 * Move button and the dossier's stepper do the same without dragging.
 */
const laneAt = (x, y) => document.elementFromPoint(x, y)?.closest?.('[data-lane]')?.dataset.lane || null;
function liftCard(s, x, y, setGhost) {
  s.active = true;
  setGhost({ app: s.app, x, y, w: s.rect.width, ox: s.sx - s.rect.left, oy: s.sy - s.rect.top, over: laneAt(x, y) });
  try { navigator.vibrate?.(8); } catch { /* not on this device */ }
}

function useLaneDrag(onDrop) {
  const [ghost, setGhost] = useState(null); // { app, x, y, w, ox, oy, over }
  const st = useRef(null);
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;


  useEffect(() => {
    const onMove = (e) => {
      const s = st.current;
      if (!s || e.pointerId !== s.id) return;
      const far = Math.hypot(e.clientX - s.sx, e.clientY - s.sy) > 8;
      if (!s.active) {
        if (s.touch) { if (far) { clearTimeout(s.timer); st.current = null; } return; } // a swipe: let it scroll
        if (!far) return;
        liftCard(s, e.clientX, e.clientY, setGhost);
      }
      // Near the side of the lanes, keep them scrolling so a far lane can be reached.
      const strip = s.strip;
      if (strip) {
        const r = strip.getBoundingClientRect();
        if (e.clientX < r.left + 36) strip.scrollLeft -= 14; else if (e.clientX > r.right - 36) strip.scrollLeft += 14;
      }
      setGhost((g) => g && { ...g, x: e.clientX, y: e.clientY, over: laneAt(e.clientX, e.clientY) });
    };
    const onUp = (e) => {
      const s = st.current;
      if (!s || e.pointerId !== s.id) return;
      clearTimeout(s.timer);
      st.current = null;
      if (!s.active) return;
      s.card.dataset.dragged = '1'; // the click that follows a drop doesn't open the dossier
      setTimeout(() => { delete s.card.dataset.dragged; }, 50);
      const lane = e.type === 'pointerup' ? laneAt(e.clientX, e.clientY) : null;
      setGhost(null);
      if (lane) dropRef.current(s.app, lane);
    };
    // While a finger drags a card the page must not scroll under it.
    const noScroll = (e) => { if (st.current?.active) e.preventDefault(); };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('touchmove', noScroll, { passive: false });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('touchmove', noScroll);
    };
  }, []);

  const start = (e, app) => {
    if (e.button !== 0 || e.target.closest('[data-nodrag]')) return;
    const card = e.currentTarget;
    const s = { app, id: e.pointerId, sx: e.clientX, sy: e.clientY, rect: card.getBoundingClientRect(), card, strip: card.closest('.job-lanes'), touch: e.pointerType !== 'mouse', active: false, timer: null };
    st.current = s;
    if (s.touch) s.timer = setTimeout(() => { if (st.current === s) liftCard(s, s.sx, s.sy, setGhost); }, 380);
  };
  return { ghost, start };
}

function Pipeline({ applications, byListing, gaps, asList, onOpen, onMove, onAdd, onTab }) {
  const [showDone, setShowDone] = useState(false);
  const live = applications.filter((a) => isLive(a.status)).length;
  const finished = applications.length - live;
  const lanes = LANES.filter((l) => l.id !== 'finished' || showDone);
  const gapSet = useMemo(() => new Set(gaps.map((g) => g.company)), [gaps]);
  const drop = (a, laneId) => onMove(a, dropStatus(a, laneId), { undo: true });
  const { ghost, start } = useLaneDrag(drop);

  if (!applications.length) {
    return (
      <Empty title="No applications yet"
        action={<div className="job-detail-row"><button type="button" className="job-btn is-primary" onClick={() => onTab('matches')}>See your matches</button><button type="button" className="job-btn" onClick={onAdd}><Plus weight="bold" aria-hidden="true" />Add one you found</button></div>}>
        Say Interested on a match and it lands here with a packet written for it. Replies in your email move cards along on their own.
      </Empty>
    );
  }

  const head = (
    <div className="job-bar job-pipe-bar">
      <p className="job-pipe-sum"><b className="job-num">{live}</b> in progress</p>
      {finished > 0 && (
        <button type="button" className="job-btn is-quiet" aria-pressed={showDone} onClick={() => setShowDone((v) => !v)}>
          {showDone ? 'Hide finished' : `Show ${finished} finished`}
        </button>
      )}
    </div>
  );

  if (asList) {
    return (
      <>
        {head}
        {lanes.map((l) => {
          const items = applications.filter((a) => l.stages.includes(a.status));
          if (!items.length) return null;
          return (
            <Module key={l.id} title={`${l.name} (${items.length})`}>
              {items.map((a) => {
                const fit = fitOf(a, byListing);
                return <Row key={a.id} lead={fit == null ? <Briefcase weight="bold" aria-hidden="true" /> : <b className="job-num">{fit}</b>} title={a.title}
                  detail={`${a.company}, ${a.assumed_from ? 'assumed rejected' : STAGE_NAME[a.status].toLowerCase()}`} onClick={() => onOpen(a.id)} />;
              })}
            </Module>
          );
        })}
      </>
    );
  }

  return (
    <>
      {head}
      <div className={`job-lanes${ghost ? ' is-dragging' : ''}`} style={{ '--lanes': lanes.length }}>
        {lanes.map((l) => {
          const items = applications.filter((a) => l.stages.includes(a.status));
          const target = ghost && ghost.over === l.id && dropStatus(ghost.app, l.id);
          return (
            <section key={l.id} className={`job-lane is-${l.id}${target ? ' is-over' : ''}`} data-lane={l.id} aria-labelledby={`job-lane-${l.id}`}>
              <h3 className="job-lane-head" id={`job-lane-${l.id}`}><span>{l.name}</span><em className="job-num">{items.length}</em></h3>
              <ul className="job-lane-cards">
                {!items.length && <li className="job-lane-empty">{LANE_EMPTY[l.id]}</li>}
                {items.map((a) => (
                  <LaneCard key={a.id} app={a} fit={fitOf(a, byListing)} gap={gapSet.has(a.company)} lifted={ghost?.app.id === a.id}
                    onOpen={onOpen} onMove={onMove} onPointerDown={start} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <p className="job-hint job-lanes-hint">Drag a card to another lane (on a phone, press and hold first), or tap Move. Tap a card for its resume, packet and history.</p>
      {ghost && (
        <div className="job-ghost" aria-hidden="true" style={{ width: ghost.w, transform: `translate(${ghost.x - ghost.ox}px, ${ghost.y - ghost.oy}px) rotate(-2deg)` }}>
          <b>{ghost.app.title}</b><small>{ghost.app.company}</small>
        </div>
      )}
    </>
  );
}

const LANE_EMPTY = { interested: 'Say Interested on a match', applied: 'Nothing sent yet', interview: 'No interviews yet', offer: 'Nothing yet', finished: 'Nothing finished' };

function LaneCard({ app: a, fit, gap, lifted, onOpen, onMove, onPointerDown }) {
  const next = nextLane(a.status);
  const sub = a.assumed_from ? 'Assumed rejected'
    : a.status === 'preparing' && !a.packet ? 'Writing packet…'
    : ['ready', 'received', 'screening', 'accepted', 'withdrawn'].includes(a.status) ? STAGE_NAME[a.status] : '';
  return (
    <li className={`job-lc${lifted ? ' is-lifted' : ''}${a.status === 'ready' ? ' is-ready' : ''}`} onPointerDown={(e) => onPointerDown(e, a)}>
      <button type="button" className="job-lc-open" onClick={(e) => { if (e.currentTarget.closest('[data-dragged]')) return; onOpen(a.id); }}
        aria-label={`${a.title} at ${a.company}${fit != null ? `, fit ${fit}` : ''}${sub ? `, ${sub}` : ''}. Open`}>
        <b>{a.title}</b>
        <span className="job-lc-co">{a.company}</span>
        <span className="job-lc-meta">
          {fit != null && <span className={`job-fit${fit >= 85 ? ' is-high' : ''}`}><span className="job-num">{fit}</span> fit</span>}
          {sub && <span className={`job-lc-sub${a.status === 'ready' ? ' is-ready' : ''}`}>{sub}</span>}
          {gap && <span className="job-lc-warn" title="Hive can’t watch this company’s portal yet"><Warning weight="fill" aria-hidden="true" />Portal</span>}
        </span>
      </button>
      {next && (
        <button type="button" className="job-lc-move" data-nodrag="" onClick={() => onMove(a, dropStatus(a, next.id), { undo: true })} aria-label={`Move ${a.title} at ${a.company} to ${next.name}`} title={`Move to ${next.name}`}>
          <ArrowRight weight="bold" aria-hidden="true" />
        </button>
      )}
    </li>
  );
}

function AddApp({ onAdd }) {
  const [f, setF] = useState({ company: '', title: '', url: '', status: 'applied' });
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setErr(await onAdd({ ...f, url: f.url.trim() || undefined }) || '');
  };
  return (
    <form className="job job-form job-add" onSubmit={submit}>
      <Field label="Company"><input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} required maxLength={120} autoComplete="off" /></Field>
      <Field label="Job title"><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required maxLength={200} autoComplete="off" /></Field>
      <Field label="Link to the posting (optional)"><input type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" autoComplete="off" /></Field>
      <Field label="Where it stands">
        <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          {['preparing', 'applied', 'received', 'screening', 'interview', 'offer'].map((s) => <option key={s} value={s}>{STAGE_NAME[s]}</option>)}
        </select>
      </Field>
      {err && <p className="job-err" role="alert">{err}</p>}
      <div><button type="submit" className="job-btn is-primary">Add application</button></div>
    </form>
  );
}

/* ------------------------------------------------------------- Dossier -- */

const DOSSIER_TABS = [{ key: 'fit', label: 'Fit' }, { key: 'resume', label: 'Resume' }, { key: 'packet', label: 'Packet' }, { key: 'history', label: 'History' }];

/**
 * Everything about one application, in the rising sheet: where it stands and
 * what Hive needs from you on top, then Fit, Resume, Packet and History.
 */
function Dossier({ app, listing, pdf, events, resumes, gap, onClose, onMove, onPatch, onRemove, onTailor, onDownload, onPortal }) {
  const [tab, setTab] = useState('fit');
  const [desc, setDesc] = useState(app.description || '');
  const fit = listing?.score ?? null;
  const status = [app.company, listing?.location, listing?.salary_text].filter(Boolean).join(' · ');
  const sendable = ['preparing', 'ready'].includes(app.status);
  return (
    <DetailSheet app="jobs" title={app.title} status={status} tabs={DOSSIER_TABS} tab={tab} onTab={setTab} onClose={onClose}
      actions={(sendable || app.url) && (
        <div className="job job-dossier-actions">
          {sendable && <button type="button" className="hs-btn" onClick={() => onMove(app, 'applied', { undo: true })}><Check weight="bold" aria-hidden="true" />I sent it</button>}
          {app.url && <a className={`hs-btn${sendable ? ' quiet' : ''}`} href={app.url} target="_blank" rel="noopener noreferrer"><ArrowSquareOut weight="bold" aria-hidden="true" />Open posting</a>}
        </div>
      )}>
      <div className="job job-dossier">
        <div className={`job-dtop${fit == null ? ' no-fit' : ''}`}>
          {fit != null && <div className={`job-ring${fit >= 85 ? ' is-high' : ''}`} style={{ '--p': fit }} role="img" aria-label={`Fit ${fit} out of 100, ${fitName(fit)}`}><b className="job-num">{fit}</b><small>fit</small></div>}
          <div className="job-dmeta">
            <b>{app.assumed_from ? 'Assumed rejected' : stepOf(app.status) < 0 ? STAGE_NAME[app.status] : fit != null ? fitName(fit) : 'Added by you'}</b>
            <label className="job-field-inline job-exact">Exact stage
              <select value={app.status} onChange={(e) => onMove(app, e.target.value, { undo: true })}>
                {PICKABLE.map((s) => <option key={s} value={s}>{STAGE_NAME[s]}</option>)}
              </select>
            </label>
          </div>
          <Stepper app={app} onMove={onMove} />
        </div>
        {gap && (
          <div className="job-need" role="status">
            <h4>Need your help</h4>
            <p>Hive can’t watch {app.company}’s portal yet. Add its {gap.missing === 'login' ? 'link and login' : 'link'} so status changes are tracked.</p>
            <button type="button" className="job-btn" onClick={() => onPortal(app.company)}>Add portal details</button>
          </div>
        )}
        {app.assumed_from && (
          <div className="job-need" role="status">
            <h4>Assumed rejected</h4>
            <p>You haven’t heard back in a while, so Hive moved this out of your way. It comes back on its own if they write.</p>
            <button type="button" className="job-btn" onClick={() => onMove(app, app.assumed_from)}>They’re still considering me</button>
          </div>
        )}
        {tab === 'fit' && <FitTab app={app} listing={listing} onTab={setTab} />}
        {tab === 'resume' && <ResumeTab app={app} pdf={pdf} resumes={resumes} desc={desc} setDesc={setDesc} onPatch={onPatch} onTailor={onTailor} onDownload={onDownload} />}
        {tab === 'packet' && <PacketTab app={app} onMove={onMove} />}
        {tab === 'history' && <HistoryTab app={app} events={events} onPatch={onPatch} onRemove={onRemove} />}
      </div>
    </DetailSheet>
  );
}

/** Found → Packet ready → Applied → Interview → Offer: tap a step to move there (the Exact stage picker beside it has every stage). */
function Stepper({ app, onMove }) {
  const at = stepOf(app.status);
  return (
    <ol className={`job-steps${at < 0 ? ' is-ended' : ''}`} aria-label="Where it stands">
      {STEPS.map((s, i) => (
        <li key={s.id} className={i < at ? 'is-done' : i === at ? 'is-now' : ''}>
          <button type="button" aria-current={i === at ? 'step' : undefined} onClick={() => i !== at && onMove(app, s.status, { undo: true })}
            aria-label={i === at ? `${s.name}, current step` : `Move to ${s.name}`}>
            <i aria-hidden="true">{i < at && <Check weight="bold" />}</i><em>{s.name}</em>
          </button>
        </li>
      ))}
    </ol>
  );
}

function FitTab({ app, listing, onTab }) {
  const t = app.tailor?.status === 'done' ? app.tailor : null;
  return (
    <>
      {listing?.reason && <Module title={listing.score != null ? `Why Hive says ${fitName(listing.score).toLowerCase()}` : 'Why it fits'}><p className="job-mp">{listing.reason}</p></Module>}
      {t ? (
        <>
          {t.matched?.length > 0 && <Module title="Keywords you match"><p className="job-chips job-mp">{t.matched.map((k) => <span key={k} className="is-ok">{k}</span>)}</p></Module>}
          {t.missing?.length > 0 && (
            <Module title="Asked for, but not in your resumes">
              <div className="job-mp">
                <MissingSkills names={t.missing} />
                <p className="job-hint">Hive left these out on purpose. Tap one to tell Hive if you know it: it goes in your profile, and only “Know it” can go on a resume.</p>
              </div>
            </Module>
          )}
          {t.risks?.length > 0 && <Module title="Could trip an ATS"><p className="job-chips job-mp">{t.risks.map((k) => <span key={k} className="is-warn">{k}</span>)}</p></Module>}
        </>
      ) : (
        <Module title="Keywords and gaps">
          <div className="job-mp">
            <p className="job-hint">Build your resume for this role and Hive shows which of the posting’s keywords you match, what it asks for that isn’t in your resumes, and what could trip an applicant tracking system.</p>
            <button type="button" className="job-btn" onClick={() => onTab('resume')}><FileText weight="bold" aria-hidden="true" />Go to Resume</button>
          </div>
        </Module>
      )}
      {!listing?.reason && !app.url && !t && <p className="job-hint">You added this one yourself, so Hive hasn’t scored it.</p>}
    </>
  );
}

function ResumeTab({ app, pdf, resumes, desc, setDesc, onPatch, onTailor, onDownload }) {
  const p = app.packet;
  return (
    <>
      {p?.highlights?.length > 0 && <Module title="Lead with"><ol className="job-points job-mp">{p.highlights.map((h) => <li key={h}>{h}</li>)}</ol></Module>}
      {p?.resume_focus && <Module title="On your resume"><p className="job-mp">{p.resume_focus}</p></Module>}
      <TailorBox app={app} pdf={pdf} resumes={resumes} desc={desc} setDesc={setDesc} onPatch={onPatch} onTailor={onTailor} onDownload={onDownload} />
    </>
  );
}

function PacketTab({ app, onMove }) {
  const [copied, setCopied] = useState(false);
  const p = app.packet;
  const copy = async () => {
    try { await navigator.clipboard.writeText(p.cover_letter); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* the text is selectable */ }
  };
  if (!p) {
    return app.status === 'preparing'
      ? <p className="job-working" role="status"><ArrowsClockwise weight="bold" className="job-spin" aria-hidden="true" />Hive is writing the packet from your resume. This takes a minute. If it doesn’t appear, check that your resume is in Profile and automation isn’t Off in Settings.</p>
      : <p className="job-hint">No packet for this one. Hive writes one when you say Interested on a match.</p>;
  }
  return (
    <>
      <Module title="Cover letter">
        <div className="job-mp">
          <p className="job-hint">Written only from your resume. Read it, change anything, then send it on the company’s site.{app.auto ? ' Hive prepared this on its own because the role beat your match bar.' : ''}</p>
          <div className="job-letter">{p.cover_letter}</div>
          <div className="job-detail-row">
            <button type="button" className="job-btn" onClick={copy}><Copy weight="bold" aria-hidden="true" />{copied ? 'Copied' : 'Copy cover letter'}</button>
            {['preparing', 'ready'].includes(app.status) && <button type="button" className="job-btn is-primary" onClick={() => onMove(app, 'applied', { undo: true })}><Check weight="bold" aria-hidden="true" />I sent it</button>}
          </div>
        </div>
      </Module>
      {p.questions?.length > 0 && (
        <Module title={`Short answers and likely questions (${p.questions.length})`}>
          {p.questions.map((x, i) => (
            <details key={x.q} className="job-acc" open={i === 0}>
              <summary>{x.q}</summary>
              <p>{x.a}</p>
            </details>
          ))}
        </Module>
      )}
    </>
  );
}

function HistoryTab({ app, events, onPatch, onRemove }) {
  const [notes, setNotes] = useState(app.notes || '');
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <Module title="History">
        {events.length ? (
          <ol className="job-timeline job-mp">
            {events.map((e) => (
              <li key={e.id}>
                <time className="job-date">{when(e.happened_on)}</time>
                <div>
                  <b>{STAGE_NAME[e.status] || e.status}</b>
                  {e.note && <span className="job-ev-note">{e.note}</span>}
                  <small>{EVENT_FROM[e.source] || ''}</small>
                </div>
              </li>
            ))}
          </ol>
        ) : <p className="job-hint job-mp">No history yet.</p>}
      </Module>
      <Module title="Notes">
        <div className="job-mp">
          <label className="job-field-block"><span className="job-sr">Notes</span>
            <textarea rows={4} value={notes} maxLength={4000} onChange={(e) => setNotes(e.target.value)} placeholder="Who you spoke to, what to ask, deadlines" />
          </label>
          <div className="job-detail-row">
            <button type="button" className="job-btn" disabled={notes === (app.notes || '')} onClick={() => onPatch(app, { notes })} aria-describedby={`job-notes-why-${app.id}`}>Save notes</button>
            <span id={`job-notes-why-${app.id}`} className="job-sr">{notes === (app.notes || '') ? 'Change the notes first.' : ''}</span>
          </div>
        </div>
      </Module>
      <div className="job-detail-row job-danger">
        {confirm ? (
          <>
            <button type="button" className="job-btn is-danger" onClick={() => onRemove(app)}>Yes, remove it and its history</button>
            <button type="button" className="job-btn is-quiet" onClick={() => setConfirm(false)}>Keep</button>
          </>
        ) : <button type="button" className="job-btn is-quiet is-bad" onClick={() => setConfirm(true)}><Trash weight="bold" aria-hidden="true" />Remove this application</button>}
      </div>
    </>
  );
}

const EVENT_FROM = { email: 'From your email', you: 'You', hive: 'Hive', import: 'Imported' };

function TailorBox({ app, pdf, resumes, desc, setDesc, onPatch, onTailor, onDownload }) {
  const t = app.tailor;
  const docx = (resumes || []).filter((r) => r.status === 'ready' && (r.mime?.includes('wordprocessingml') || r.mime?.includes('x-tex') || r.mime?.includes('x-latex')));
  const running = t && ['queued', 'running'].includes(t.status);
  const closed = ['rejected', 'withdrawn', 'accepted'].includes(app.status);
  const why = !docx.length ? 'Add a Word (.docx) or LaTeX (Overleaf .zip) resume in Profile first. Hive edits your own file so the formatting stays yours.' : running ? 'Hive is building it now.' : '';
  const dirty = desc !== (app.description || '');
  return (
    <Module title="Resume for this role">
      <div className="job-tailor job-mp">
        <p className="job-hint">Hive rewrites your own resume for this job: it reorders and rewords what’s true, uses the posting’s keywords where they honestly fit, and keeps your fonts and layout. It never adds experience or numbers you don’t already have. Building also rewrites the cover letter from the same posting.</p>
        {t?.status === 'done' && (
          <div className="job-detail-row">
            {pdf?.status === 'ready' && <button type="button" className="job-btn is-primary" onClick={() => onDownload(pdf.id, pdf.name)}><DownloadSimple weight="bold" aria-hidden="true" />Download PDF</button>}
            {pdf?.status === 'reading' && <button type="button" className="job-btn is-primary" disabled aria-describedby={`pdf-${app.id}`}><ArrowsClockwise weight="bold" className="job-spin" aria-hidden="true" />Making your PDF…</button>}
            {t.file && <button type="button" className={`job-btn${pdf ? '' : ' is-primary'}`} onClick={() => onDownload(t.file, t.name)}><DownloadSimple weight="bold" aria-hidden="true" />{pdf ? `Source (${t.how === 'tex' ? '.tex' : '.docx'})` : `Download ${t.name || 'resume'}`}</button>}
            {t.base && <small>Built from {t.base}</small>}
          </div>
        )}
        {t?.status === 'done' && pdf?.status === 'reading' && <p className="job-hint" id={`pdf-${app.id}`} role="status">Compiling the PDF on your own computer. It shows up here in a minute or two. If it doesn’t, that computer is off, and the source file is ready now.</p>}
        {t?.status === 'done' && pdf?.status === 'failed' && <p className="job-hint">The PDF didn’t compile{pdf.error ? `: ${pdf.error}` : ''}. Hive is told, and the source file is fine to use meanwhile.</p>}
        {!closed && (
          <label className="job-field-block"><span className="job-label">Job posting text</span>
            <textarea rows={5} value={desc} maxLength={20000} onChange={(e) => setDesc(e.target.value)}
              placeholder={app.url ? 'Paste the job description. If you leave this empty, Hive tries to read the posting link.' : 'Paste the job description here.'} />
          </label>
        )}
        <div className="job-detail-row">
          {dirty && <button type="button" className="job-btn" onClick={() => onPatch(app, { description: desc })}>Save posting text</button>}
          <button type="button" className={`job-btn${t?.status === 'done' ? '' : ' is-primary'}`} disabled={!!why || dirty} aria-describedby={why ? `why-${app.id}` : undefined}
            onClick={() => onTailor(app)}><FileText weight="bold" aria-hidden="true" />{t?.status === 'done' ? 'Build it again' : 'Build my resume for this role'}</button>
        </div>
        {why && <p className="job-hint" id={`why-${app.id}`}>{why}</p>}
        {dirty && !why && <p className="job-hint">Save the posting text first so Hive uses it.</p>}
        {running && <p className="job-working" role="status"><ArrowsClockwise weight="bold" className="job-spin" aria-hidden="true" />Reading the posting and your resumes. This takes a minute or two.</p>}
        {t?.status === 'failed' && <p className="job-err" role="alert">{t.error || 'Couldn’t build it. Try again.'}</p>}
      </div>
      {t?.status === 'done' && (
        <div className="job-tailored job-mp">
          {t.thin && <p className="job-hint">The posting text was short, so the match is looser. Paste the full description and build again for a sharper fit.</p>}
          {t.changes?.length > 0 && (<><h4>What changed</h4><ul className="job-points">{t.changes.map((c, i) => <li key={i}>{c}</li>)}</ul></>)}
          {t.kept?.length > 0 && (<details className="job-acc"><summary>Left as it was ({t.kept.length})</summary><ul className="job-points">{t.kept.map((c, i) => <li key={i}>{c}</li>)}</ul></details>)}
          <p className="job-hint">Keywords, gaps and ATS risks are on the Fit tab. Read it before you send it: Hive changes wording, not facts, but you know your history best.</p>
        </div>
      )}
    </Module>
  );
}

/** Gaps from a tailored resume, each tappable: answer once and Hive remembers it in the profile skills. */
function MissingSkills({ names }) {
  const { skills, save, busy } = useContext(SkillsCtx);
  const [openName, setOpenName] = useState(null);
  const level = (n) => skills.find((x) => x.name.toLowerCase() === n.toLowerCase())?.level;
  const mark = { know: 'Know it', learn: 'Can learn quickly', no: 'No' };
  const answer = async (name, lv) => { if (await save([{ name, level: lv }])) setOpenName(null); };
  return (
    <ul className="job-gaps">
      {names.map((n) => (
        <li key={n}>
          <button type="button" className={`job-gap is-${level(n) || 'open'}`} aria-expanded={openName === n} onClick={() => setOpenName(openName === n ? null : n)}>
            {n}{level(n) ? ` · ${mark[level(n)]}` : ''}
          </button>
          {openName === n && (
            <div className="job-chips" role="group" aria-label={`Do you know ${n}?`}>
              {SKILL_CHOICES.map(([v, t]) => <button key={v} type="button" disabled={busy} aria-pressed={level(n) === v} onClick={() => answer(n, v)}>{t}</button>)}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function AskCompany({ c, busy, onCompany }) {
  const [url, setUrl] = useState('');
  return (
    <li>
      <div><b>{c.name}</b><small>{c.why}</small>
        <label className="job-field-block"><span className="job-sr">Careers page link for {c.name}</span>
          <input type="url" inputMode="url" placeholder="https://company.com/careers" value={url} onChange={(e) => setUrl(e.target.value)} />
        </label>
      </div>
      <div className="job-detail-row">
        <button type="button" className="job-btn" onClick={() => onCompany('link', c.name, url)} disabled={busy || !url.trim()} aria-describedby={`job-ask-${c.name.replace(/\W/g, '')}`}>Use this link</button>
        <span id={`job-ask-${c.name.replace(/\W/g, '')}`} className="job-sr">{!url.trim() ? 'Paste a link first.' : ''}</span>
        <button type="button" className="job-btn is-quiet" onClick={() => onCompany('hide', c.name)} disabled={busy} aria-label={`Hide ${c.name}`}>Hide</button>
      </div>
    </li>
  );
}

/* ------------------------------------------------------------- Profile -- */

const LINES = (list) => (list || []).join('\n');

function Profile({ profile, resumes, onSkills, skillBusy, busy, onCompany, companyBusy, onSave, onUpload, onDelResume, onDownload }) {
  const [f, setF] = useState(() => ({
    titles: LINES(profile?.titles), fields: LINES(profile?.fields), locations: LINES(profile?.locations), remote: profile?.remote || 'any',
    companies_want: LINES(profile?.companies_want), companies_avoid: LINES(profile?.companies_avoid), words_avoid: LINES(profile?.words_avoid), sensitive_terms: LINES(profile?.sensitive_terms), weights: { titles: 'important', fields: 'important', locations: 'important', work_style: 'important', salary: 'important', companies: 'important', ...(profile?.weights || {}) },
    years_experience: profile?.years_auto === false ? (profile?.years_experience ?? '') : '', years_margin: profile?.years_margin ?? 2, skills: profile?.skills || [], newSkill: '',
    salary_min: profile?.salary_min ?? '', about: profile?.about || '', resume_text: profile?.resume_text || '',
  }));
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const lvl = (k) => ({ level: f.weights[k], onLevel: (v) => setF({ ...f, weights: { ...f.weights, [k]: v } }) });
  const submit = async (e) => {
    e.preventDefault();
    setErr(await onSave({
      ...profile, titles: toList(f.titles), fields: toList(f.fields), locations: toList(f.locations), remote: f.remote,
      companies_want: toList(f.companies_want), companies_avoid: toList(f.companies_avoid), words_avoid: toList(f.words_avoid), sensitive_terms: toList(f.sensitive_terms), weights: f.weights,
      years_experience: f.years_experience === '' ? null : Number(f.years_experience), years_margin: Number(f.years_margin), skills: f.skills,
      salary_min: f.salary_min === '' ? null : Number(f.salary_min), about: f.about, resume_text: f.resume_text,
      apply_mode: profile?.apply_mode || 'ask', min_score: profile?.min_score ?? 70, scan_daily: profile?.scan_daily !== false, stale_days: profile?.stale_days ?? 120,
    }) || '');
  };
  return (
    <form className="job-form" onSubmit={submit}>
      {!!profile?.skill_asks?.length && <SkillQuestions asks={profile.skill_asks} onSave={onSkills} busy={skillBusy} />}
      <div className="job-intro">
        <h2>{profile ? 'What you’re looking for' : 'Start here: what are you looking for?'}</h2>
        <p>Hive matches roles against this and your resume. One item per line. Everything stays private to you.</p>
      </div>
      <div className="job-two">
        <Weighted label="Job titles you’d take" hint="One per line" {...lvl('titles')}><textarea rows={4} value={f.titles} onChange={set('titles')} placeholder={'Operations manager\nProject coordinator'} /></Weighted>
        <Weighted label="Fields or industries" hint="One per line" {...lvl('fields')}><textarea rows={4} value={f.fields} onChange={set('fields')} placeholder={'Agriculture\nLogistics'} /></Weighted>
        <Weighted label="Locations" hint="Cities or regions" {...lvl('locations')}><textarea rows={3} value={f.locations} onChange={set('locations')} placeholder={'Austin, TX\nDallas, TX'} /></Weighted>
        <Weighted label="Work style" {...lvl('work_style')}>
          <select value={f.remote} onChange={set('remote')}>
            <option value="any">Any of these</option><option value="remote">Remote only</option><option value="hybrid">Hybrid is fine</option><option value="onsite">On site</option>
          </select>
        </Weighted>
        <Weighted label="Preferred companies" hint="Your first choices, not the only ones. Hive reads their job boards every morning, and gives them a boost; other companies still show up." {...lvl('companies')}><textarea rows={4} value={f.companies_want} onChange={set('companies_want')} /></Weighted>
        <Field label="Companies to skip"><textarea rows={4} value={f.companies_avoid} onChange={set('companies_avoid')} /></Field>
        <Field label="Words to block" hint="Roles with any of these in the title or description are dropped, never scored or pinged"><textarea rows={3} value={f.words_avoid} onChange={set('words_avoid')} placeholder={'avionics'} /></Field>
        <Field label="Never mention" hint="Project, program or product names and internal terms Hive must never put in a resume or application, one per line"><textarea rows={3} value={f.sensitive_terms} onChange={set('sensitive_terms')} /></Field>
        <Weighted label="Lowest yearly salary" hint="Roles that show less than this score low" {...lvl('salary')}><input type="number" inputMode="numeric" min="0" step="1000" value={f.salary_min} onChange={set('salary_min')} placeholder="85000" /></Weighted>
        <Field label="Anything else" hint="What matters to you in a job"><textarea rows={3} value={f.about} onChange={set('about')} maxLength={2000} /></Field>
      </div>
      {profile && (
        <section className="job-found" aria-labelledby="job-found-h">
          <h2 id="job-found-h">Companies Hive found for you</h2>
          <p className="job-hint">Suggested from your favorites and what you’ve said yes and no to. Hive only lists ones with an open job board, and reads them every scan.</p>
          {(profile.companies_found || []).filter((c) => c.status === 'new').length > 0 && (
            <ul className="job-vault">
              {(profile.companies_found || []).filter((c) => c.status === 'new').map((c) => (
                <li key={c.name}>
                  <div><b>{c.name}</b><small>{c.why} · {c.jobs} open role{c.jobs === 1 ? '' : 's'} that fit</small></div>
                  <div className="job-detail-row">
                    <button type="button" className="job-btn" onClick={() => onCompany('prefer', c.name)} disabled={companyBusy}>Prefer</button>
                    <button type="button" className="job-btn is-quiet" onClick={() => onCompany('hide', c.name)} disabled={companyBusy} aria-label={`Hide ${c.name}`}>Hide</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {(profile.companies_found || []).filter((c) => c.status === 'ask').length > 0 && (
            <div className="job-ask">
              <h3>Need your help</h3>
              <p className="job-hint">These could be a good fit, but Hive can’t read their job boards. Paste each company’s careers page link and Hive will read it from now on, or hide it.</p>
              <ul className="job-vault">
                {(profile.companies_found || []).filter((c) => c.status === 'ask').map((c) => <AskCompany key={c.name} c={c} busy={companyBusy} onCompany={onCompany} />)}
              </ul>
            </div>
          )}
          <button type="button" className="job-btn" onClick={() => onCompany('refresh')} disabled={companyBusy} aria-describedby="job-found-why">
            <ArrowsClockwise weight="bold" aria-hidden="true" />Find more companies
          </button>
          <span id="job-found-why" className="job-sr">{companyBusy ? 'Hive is already looking.' : 'Asks Hive to suggest and check new companies now.'}</span>
        </section>
      )}
      <div className="job-two">
        <Field label="Years of experience" hint={profile?.years_experience != null && profile?.years_auto !== false ? `Left blank, Hive reads it from your resumes: it found ${profile.years_experience}.` : 'Leave blank and Hive reads it from your resumes.'}>
          <input type="number" min="0" max="60" inputMode="numeric" value={f.years_experience} onChange={set('years_experience')} placeholder={profile?.years_experience != null ? String(profile.years_experience) : 'From your resumes'} />
        </Field>
        <Field label="Hide roles asking for more than" hint="Roles that state no requirement always stay.">
          <select value={f.years_margin} onChange={set('years_margin')}>{[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n === 0 ? 'Exactly your years' : `Your years + ${n}`}</option>)}</select>
        </Field>
      </div>
      <Field label="Skills you told Hive about" hint="Know it counts like your resume. Can learn quickly is a small gap. No is a real gap.">
        <ul className="job-skills">
          {f.skills.map((x) => (
            <li key={x.name}>
              <span>{x.name}</span>
              <select aria-label={`${x.name} level`} value={x.level} onChange={(e) => setF({ ...f, skills: f.skills.map((y) => (y === x ? { ...y, level: e.target.value } : y)) })}>{SKILL_CHOICES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
              <button type="button" className="job-icon" aria-label={`Remove ${x.name}`} onClick={() => setF({ ...f, skills: f.skills.filter((y) => y !== x) })}><X weight="bold" aria-hidden="true" /></button>
            </li>
          ))}
          <li className="job-skill-add">
            <input value={f.newSkill} onChange={set('newSkill')} placeholder="Add a skill, like Kubernetes" maxLength={40} aria-label="Skill to add" />
            <button type="button" className="job-btn" disabled={!f.newSkill.trim()} onClick={() => setF({ ...f, skills: [...f.skills, { name: f.newSkill.trim(), level: 'know' }], newSkill: '' })}><Plus weight="bold" aria-hidden="true" />Add</button>
          </li>
        </ul>
      </Field>
      <Field label="Your resume" hint="Paste the text. Hive writes applications only from what’s here, and never invents experience.">
        <textarea className="job-resume" rows={14} value={f.resume_text} onChange={set('resume_text')} maxLength={30000} />
      </Field>
      {err && <p className="job-err" role="alert">{err}</p>}
      <div><button type="submit" className="job-btn is-primary" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button></div>
      <ResumeFiles resumes={resumes} onUpload={onUpload} onDelete={onDelResume} onDownload={onDownload} />
    </form>
  );
}

/**
 * A file button that works on iPhone: the real input is inside the label (so a
 * tap on the label opens the picker, no script click), it is visually hidden
 * but not display:none, and it has no accept filter, because iOS greys out
 * files whose type it doesn't match (.xlsx, .zip). The server checks the type.
 */
function FilePick({ label, busyLabel, busy, onFile }) {
  return (
    <label className={`job-btn job-pick${busy ? ' is-busy' : ''}`}>
      <FileArrowUp weight="bold" aria-hidden="true" />{busy ? busyLabel : label}
      <input type="file" className="job-sr" disabled={busy} onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) onFile(file);
        // Reset after the picker closes so the same file can be chosen again.
        setTimeout(() => { try { e.target.value = ''; } catch { /* already gone */ } }, 0);
      }} />
    </label>
  );
}

function ResumeFiles({ resumes, onUpload, onDelete, onDownload }) {
  const [err, setErr] = useState('');
  const [sending, setSending] = useState(false);
  const pick = async (file) => {
    setSending(true);
    setErr((await onUpload(file)) || '');
    setSending(false);
  };
  return (
    <section className="job-files">
      <h2>Your resumes</h2>
      <p className="job-hint">Upload every version you have. Hive pools the experience from all of them, then builds a resume for each role from your Word file so the style stays yours. PDF and text files add experience; for exact formatting, include a .docx, or your LaTeX project (in Overleaf: Menu, Download, Source) and Hive hands back a .tex to drop into Overleaf.</p>
      {resumes.length > 0 && (
        <ul className="job-vault">
          {resumes.map((r) => (
            <li key={r.id}>
              <div><b>{r.name}</b>
                <small>{r.status === 'reading' ? 'Reading…' : r.status === 'failed' ? `Couldn’t read it. ${r.error || ''}` : `${r.mime?.includes('wordprocessingml') ? 'Word' : r.mime?.includes('pdf') ? 'PDF' : r.mime?.includes('tex') ? 'LaTeX' : 'Text'} · ${(r.chars || 0).toLocaleString()} characters`}</small></div>
              <span className="job-row-actions">
                {r.status === 'ready' && <button type="button" className="job-btn is-quiet" onClick={() => onDownload(r.id, r.name)} aria-label={`Download ${r.name}`}><DownloadSimple weight="bold" aria-hidden="true" /></button>}
                <button type="button" className="job-btn is-quiet is-bad" onClick={() => onDelete(r)} aria-label={`Delete ${r.name}`}><Trash weight="bold" aria-hidden="true" />Delete</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <FilePick busy={sending} onFile={pick} label="Upload a resume" busyLabel="Uploading…" />
      {err && <p className="job-err" role="alert">{err}</p>}
    </section>
  );
}

function Field({ label, hint, children }) {
  return <label className="job-field-block"><span className="job-label">{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

const LEVELS = [['must', 'Must have'], ['important', 'Important'], ['nice', 'Nice to have']];
/** Field with a "how much this matters" choice under it. */
const SKILL_CHOICES = [['know', 'Know it'], ['learn', 'Can learn quickly'], ['no', 'No']];

/** Skills good roles want that Hive hasn't been told about, asked together, answered in one tap each. */
function SkillQuestions({ asks, onSave, busy }) {
  const [pick, setPick] = useState({});
  const n = Object.keys(pick).length;
  const save = async () => { if (await onSave(Object.entries(pick).map(([name, level]) => ({ name, level })))) setPick({}); };
  return (
    <section className="job-skillq" aria-label="Skills Hive wants to ask about">
      <h3>Do you know these?</h3>
      <p className="job-hint">Roles that fit you ask for these, and they aren’t in your profile or resumes. Answer what you can; Hive remembers and scores again. Only “Know it” can go on a resume.</p>
      <ul>
        {asks.map((a) => (
          <li key={a.name}>
            <div><b>{a.name}</b><small>{a.roles > 1 ? `${a.roles} roles` : a.example}</small></div>
            <div className="job-chips" role="group" aria-label={`Do you know ${a.name}?`}>
              {SKILL_CHOICES.map(([v, t]) => <button key={v} type="button" aria-pressed={pick[a.name] === v} onClick={() => setPick({ ...pick, [a.name]: pick[a.name] === v ? undefined : v })}>{t}</button>)}
            </div>
          </li>
        ))}
      </ul>
      <button type="button" className="job-btn is-primary" disabled={!n || busy} onClick={save} aria-describedby="job-skill-why">{busy ? 'Saving…' : n ? `Save ${n} answer${n === 1 ? '' : 's'}` : 'Save answers'}</button>
      <span id="job-skill-why" className="job-sr">{n ? 'Saves the skills you picked.' : 'Pick an answer for at least one skill first.'}</span>
    </section>
  );
}

const PLATFORMS = [
  ['Toptal', 'https://www.toptal.com/talent/apply', 'Vetted freelance developers. You apply and pass its screening; well paid, clients come to you.'],
  ['Gun.io', 'https://gun.io/', 'Vetted freelance engineers matched to contract work. You apply on its site.'],
  ['Arc.dev', 'https://arc.dev/talent', 'Remote contract and full-time developer roles. You make a profile and apply.'],
  ['Contra', 'https://contra.com/', 'Free freelancer profile and portfolio; clients message you. You sign up.'],
  ['Lemon.io', 'https://lemon.io/for-developers/', 'Matches vetted developers to startup contracts. You apply on its site.'],
];

/** Platforms with no public job feed: Hive can't read them, so the person signs up or applies himself. */
function ContractPlatforms() {
  return (
    <details className="job-platforms">
      <summary>Platforms where you sign up or apply yourself</summary>
      <p className="job-hint">These match you to clients after you apply, and have no public job feed Hive can read. The roles below come from open feeds (We Work Remotely, Jobicy, Himalayas, Remotive, Remote OK).</p>
      <ul>{PLATFORMS.map(([n, u, d]) => <li key={n}><a href={u} target="_blank" rel="noreferrer noopener">{n}<ArrowSquareOut weight="bold" aria-hidden="true" /></a><span>{d}</span></li>)}</ul>
    </details>
  );
}

function Weighted({ label, hint, level, onLevel, children }) {
  return (
    <div className="job-weighted">
      <Field label={label} hint={hint}>{children}</Field>
      <label className="job-level">
        <span>How much it matters</span>
        <select value={level} onChange={(e) => onLevel(e.target.value)}>{LEVELS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
      </label>
    </div>
  );
}

/* ------------------------------------------------------------ Settings -- */

const MODES = [
  { id: 'off', name: 'Just tell me', text: 'Ping me about matches. Prepare nothing.' },
  { id: 'ask', name: 'Ask me first', text: 'Ping me with Interested and Skip. On Interested, write the application packet.' },
  { id: 'auto', name: 'Prepare matches for me', text: 'For up to three strong matches a scan, write the packet without asking and put it in Ready to send. You still send it.' },
];

function Settings({ profile, last, mailAccounts, sources, vault, busy, scanning, onSave, onScan, portalFor, onPortalUsed, onAddLogin, onDelLogin, onImportLogins }) {
  const [impErr, setImpErr] = useState('');
  const [impBusy, setImpBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ company: '', portal_url: '', username: '', password: '' });
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!portalFor) return;
    setF((x) => ({ ...x, company: portalFor }));
    setAdding(true);
    onPortalUsed();
  }, [portalFor, onPortalUsed]);
  if (!profile) return <Empty title="Fill in Profile first">Settings come after Hive knows what you’re looking for.</Empty>;
  const change = (patch) => onSave({ ...profile, ...patch });
  const result = last?.result;
  return (
    <div className="job-settings">
      <section>
        <h2>Looking</h2>
        <p className="job-hint">
          Every morning Hive reads the Gmail accounts you connected in Finances ({mailAccounts || 'none'} now) for job alerts and replies, and the boards of the companies you named.
          {!mailAccounts && ' Connect a Gmail account in Finances to read job emails and track replies.'}
        </p>
        <div className="job-detail-row">
          <button type="button" className="job-btn is-primary" onClick={onScan} disabled={busy === 'scan' || scanning}><MagnifyingGlass weight="bold" aria-hidden="true" />{scanning ? 'Looking…' : 'Look now'}</button>
          <label className="job-check"><input type="checkbox" checked={profile.scan_daily} onChange={(e) => change({ scan_daily: e.target.checked })} />Look every morning</label>
        </div>
        {sources.length > 0 && (
          <ul className="job-sources" aria-label="Job sites Hive reads">
            {sources.map((s) => (
              <li key={s.id} className={s.on ? 'is-on' : ''}>
                <div><b>{s.name}</b><small>{s.note}</small></div>
                <span className="job-flag">{s.on ? <><Check weight="bold" aria-hidden="true" />On</> : 'Needs a key'}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="job-hint">Indeed and LinkedIn don’t allow automated reading, so their jobs only come in through the alert emails you get from them.</p>
        {last && <p className="job-hint">
          {last.status === 'failed' ? `Last try failed: ${last.error}` : last.finished_at ? `Last looked ${ago(last.finished_at)}${result ? `: ${result.emails} emails read, ${result.fresh} new roles, ${result.matches} matches, ${result.updates} application updates.` : '.'}` : 'Looking now…'}
        </p>}
      </section>

      <section>
        <h2>What Hive does when something fits</h2>
        <fieldset className="job-modes">
          <legend className="job-sr">Automation</legend>
          {MODES.map((m) => (
            <label key={m.id} className={profile.apply_mode === m.id ? 'is-on' : ''}>
              <input type="radio" name="mode" checked={profile.apply_mode === m.id} onChange={() => change({ apply_mode: m.id })} />
              <span><b>{m.name}</b><small>{m.text}</small></span>
            </label>
          ))}
        </fieldset>
        <label className="job-field-inline">Ping me at a match of
          <select value={profile.min_score} onChange={(e) => change({ min_score: Number(e.target.value) })}>
            {[50, 60, 70, 80, 90].map((n) => <option key={n} value={n}>{n} or higher</option>)}
          </select>
        </label>
        <label className="job-field-inline">Assume a rejection after
          <select value={profile.stale_days ?? 120} onChange={(e) => change({ stale_days: Number(e.target.value) })}>
            {[[0, 'Never'], [60, '2 months'], [90, '3 months'], [120, '4 months'], [180, '6 months'], [365, '1 year']].map(([n, t]) => <option key={n} value={n}>{t}</option>)}
          </select>
        </label>
        <p className="job-hint">An application nobody has answered for that long moves to Rejected, marked as assumed. If the company later emails about it, or you move it back, it returns. Offers and accepted jobs are never touched.</p>
        <p className="job-hint">Hive doesn’t submit applications to employers by itself yet. It finds, scores, writes and tracks; you send the packet on the company’s site, then tap “I sent it”.</p>
      </section>

      <section>
        <h2><LockKey weight="bold" aria-hidden="true" /> Portal logins</h2>
        <p className="job-hint">For companies that make you sign in to apply or check status. Passwords are sealed on Hive’s server and never shown again, here or anywhere. Hive doesn’t use them yet; they’re kept for when it can sign in for you.</p>
        {vault.length > 0 && (
          <ul className="job-vault">
            {vault.map((v) => (
              <li key={v.id}><div><b>{v.company}</b><small>{v.username}{v.portal_url ? ` · ${new URL(v.portal_url).host}` : ''}</small></div>
                <button type="button" className="job-btn is-quiet is-bad" onClick={() => onDelLogin(v)} aria-label={`Delete the login for ${v.company}`}><Trash weight="bold" aria-hidden="true" />Delete</button></li>
            ))}
          </ul>
        )}
        {!adding ? (
          <div className="job-detail-row">
            <button type="button" className="job-btn" onClick={() => setAdding(true)}><Plus weight="bold" aria-hidden="true" />Add a login</button>
            <FilePick busy={impBusy} label="Import from a spreadsheet (.xlsx)" busyLabel="Sealing…" onFile={async (file) => { setImpBusy(true); setImpErr((await onImportLogins(file)) || ''); setImpBusy(false); }} />
          </div>
        ) : (
          <form className="job-form" onSubmit={async (e) => {
            e.preventDefault();
            const m = await onAddLogin({ ...f, portal_url: f.portal_url.trim() || undefined });
            setErr(m || '');
            if (!m) { setF({ company: '', portal_url: '', username: '', password: '' }); setAdding(false); }
          }}>
            <Field label="Company"><input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} required maxLength={120} autoComplete="off" /></Field>
            <Field label="Portal link (optional)"><input type="url" value={f.portal_url} onChange={(e) => setF({ ...f, portal_url: e.target.value })} placeholder="https://" autoComplete="off" /></Field>
            <Field label="Username or email"><input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} required maxLength={320} autoComplete="off" /></Field>
            <Field label="Password"><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required maxLength={500} autoComplete="new-password" /></Field>
            {err && <p className="job-err" role="alert">{err}</p>}
            <div className="job-detail-row"><button type="submit" className="job-btn is-primary">Seal and store</button><button type="button" className="job-btn is-quiet" onClick={() => setAdding(false)}>Cancel</button></div>
          </form>
        )}
        {impErr && <p className="job-err" role="alert">{impErr}</p>}
      </section>
      <p className="job-hint">Only you see Job Search. It keeps roles, dates and short notes about your applications, never the emails themselves.</p>
    </div>
  );
}
