/**
 * Job Search's arithmetic and wording (src/hive/Jobs.jsx), kept apart from
 * React so it can be tested (jobsModel.test.js): the stages, the funnel, how
 * long replies take, and what to do next.
 */
export const STAGES = ['preparing', 'ready', 'applied', 'received', 'screening', 'interview', 'offer', 'accepted', 'rejected', 'withdrawn'];

export const STAGE_NAME = {
  preparing: 'Preparing', ready: 'Ready to send', applied: 'Applied', received: 'In review', screening: 'Screening', interview: 'Interviewing',
  offer: 'Offer', accepted: 'Accepted', rejected: 'Not moving forward', withdrawn: 'Withdrawn',
};

/** Stages a person can move an application to by hand, in the order shown. */
export const PICKABLE = ['preparing', 'ready', 'applied', 'received', 'screening', 'interview', 'offer', 'accepted', 'rejected', 'withdrawn'];

const ORDER = Object.fromEntries(STAGES.map((s, i) => [s, i]));
const key = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '');

/**
 * Companies with a live application (sent or further along) where Hive has no portal link and login
 * to watch: no vault entry, or one with no link. [{ company, missing: 'login' | 'link' }]
 */
export function portalGaps(applications = [], vault = []) {
  const live = ['applied', 'received', 'screening', 'interview', 'offer'];
  const seen = new Map();
  for (const a of applications) {
    if (!live.includes(a.status) || !key(a.company) || seen.has(key(a.company))) continue;
    const v = vault.filter((x) => key(x.company) === key(a.company));
    if (!v.length) seen.set(key(a.company), { company: a.company, missing: 'login' });
    else if (!v.some((x) => x.portal_url)) seen.set(key(a.company), { company: a.company, missing: 'link' });
  }
  return [...seen.values()];
}

/** Where a listing came from, for the card. Remotive and Remote OK ask to be named as the source. */
export const SOURCE_NAME = { email: 'your email', greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', manual: 'you', remotive: 'Remotive', remoteok: 'Remote OK', adzuna: 'Adzuna', usajobs: 'USAJobs', serpapi: 'Google Jobs', wwr: 'We Work Remotely', jobicy: 'Jobicy', himalayas: 'Himalayas' };

export const isLive = (s) => !['accepted', 'rejected', 'withdrawn'].includes(s);
/** Past the point of having applied. */
const SENT = new Set(['applied', 'received', 'screening', 'interview', 'offer', 'accepted', 'rejected']);
/** Heard something back that isn't just a receipt. */
const HEARD = new Set(['screening', 'interview', 'offer', 'accepted']);

/** Board columns: what's being done, what's out, what's moving, how it ended. */
export const COLUMNS = [
  { id: 'todo', name: 'To send', stages: ['preparing', 'ready'] },
  { id: 'out', name: 'Waiting', stages: ['applied', 'received'] },
  { id: 'moving', name: 'In conversation', stages: ['screening', 'interview', 'offer'] },
  { id: 'done', name: 'Finished', stages: ['accepted', 'rejected', 'withdrawn'] },
];

const dayMs = 86400000;
const parse = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / dayMs);

/**
 * The numbers on the overview. `events` is every history line; the first
 * reply is the first screening, interview, offer or rejection after applying.
 * `bar` is the person's match bar: only new roles scoring at least that count as matches.
 */
export function stats(applications = [], events = [], listings = [], bar = 0) {
  const live = applications.filter((a) => isLive(a.status));
  const sent = applications.filter((a) => SENT.has(a.status) || a.applied_on);
  const heard = applications.filter((a) => HEARD.has(a.status) || a.status === 'rejected');
  const byApp = new Map();
  for (const e of events) { if (!byApp.has(e.application_id)) byApp.set(e.application_id, []); byApp.get(e.application_id).push(e); }
  const waits = [];
  for (const a of sent) {
    if (!a.applied_on) continue;
    const reply = (byApp.get(a.id) || []).filter((e) => ['screening', 'interview', 'offer', 'rejected'].includes(e.status)).map((e) => e.happened_on).sort()[0];
    if (reply) waits.push(Math.max(0, daysBetween(a.applied_on, reply)));
  }
  return {
    live: live.length,
    sent: sent.length,
    waiting: applications.filter((a) => a.status === 'applied' || a.status === 'received').length,
    conversations: applications.filter((a) => ['screening', 'interview', 'offer'].includes(a.status)).length,
    offers: applications.filter((a) => ['offer', 'accepted'].includes(a.status)).length,
    rate: sent.length ? Math.round((heard.length / sent.length) * 100) : null,
    medianWait: waits.length ? median(waits) : null,
    newMatches: listings.filter((l) => l.status === 'new' && l.score != null && l.score >= bar).length,
  };
}

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/** The funnel: how many reached each step (rejections still count as having applied). */
export function funnel(applications = []) {
  const reached = (min) => applications.filter((a) => {
    if (a.status === 'withdrawn') return false;
    if (a.status === 'rejected') return min === 'applied' || min === 'received';
    return ORDER[a.status] >= ORDER[min];
  }).length;
  return [
    { id: 'applied', name: 'Applied', n: reached('applied') },
    { id: 'screening', name: 'Talking', n: reached('screening') },
    { id: 'interview', name: 'Interviewing', n: reached('interview') },
    { id: 'offer', name: 'Offer', n: reached('offer') },
  ];
}

/** Applications sent per week for the last `weeks` weeks, oldest first. */
export function perWeek(applications = [], weeks = 8, today = new Date()) {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  end.setDate(end.getDate() - ((end.getDay() + 6) % 7)); // this Monday
  const out = [];
  for (let i = weeks - 1; i >= 0; i -= 1) {
    const start = new Date(end); start.setDate(start.getDate() - i * 7);
    const stop = new Date(start); stop.setDate(stop.getDate() + 7);
    const n = applications.filter((a) => a.applied_on && parse(a.applied_on) >= start.getTime() && parse(a.applied_on) < stop.getTime()).length;
    out.push({ start: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`, n });
  }
  return out;
}

/** Applications quiet for a while: sent and waiting with no news in `days`. */
export function quiet(applications = [], days = 10, today = new Date()) {
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return applications.filter((a) => (a.status === 'applied' || a.status === 'received') && Math.round((now - new Date(a.updated_at).setHours(0, 0, 0, 0)) / dayMs) >= days);
}

/** What to do next, most urgent first: [{ id, text, app? }]. */
export function nextUp({ applications = [], listings = [], profile, today = new Date() } = {}) {
  const out = [];
  for (const a of applications.filter((x) => x.status === 'interview')) out.push({ id: `i:${a.id}`, kind: 'interview', text: `Interview with ${a.company}: ${a.title}`, app: a.id });
  for (const a of applications.filter((x) => x.status === 'offer')) out.push({ id: `o:${a.id}`, kind: 'offer', text: `Offer from ${a.company}: decide or reply`, app: a.id });
  for (const a of applications.filter((x) => x.status === 'ready')) out.push({ id: `r:${a.id}`, kind: 'ready', text: `Review and send: ${a.title} at ${a.company}`, app: a.id });
  const fresh = listings.filter((l) => l.status === 'new' && (l.score ?? 0) >= (profile?.min_score ?? 70));
  if (fresh.length) out.push({ id: 'matches', kind: 'matches', text: `${fresh.length} new match${fresh.length === 1 ? '' : 'es'} waiting for your call` });
  for (const a of quiet(applications, 10, today).slice(0, 2)) out.push({ id: `q:${a.id}`, kind: 'quiet', text: `No word from ${a.company} in a while. Follow up?`, app: a.id });
  return out;
}

/** "92" → a label for a fit score. */
export const fitName = (score) => (score >= 85 ? 'Strong fit' : score >= 70 ? 'Good fit' : score >= 50 ? 'Partial fit' : 'Long shot');

/** $85,000 or 85k-style text for a salary number. */
export const salary = (n) => (n ? `$${Number(n).toLocaleString('en-US')}` : '');

/** Lines (one per line or comma separated) to a clean list. */
export const toList = (text) => [...new Set(String(text || '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean))];

/**
 * The redesign's pipeline lanes (Jobs.jsx Lanes). Every stage lives in exactly
 * one lane; `drop` is the stage a card gets when it's dragged (or moved) into
 * a lane it isn't in yet.
 */
export const LANES = [
  { id: 'interested', name: 'Interested', stages: ['preparing', 'ready'], drop: 'preparing' },
  { id: 'applied', name: 'Applied', stages: ['applied', 'received'], drop: 'applied' },
  { id: 'interview', name: 'Interview', stages: ['screening', 'interview'], drop: 'interview' },
  { id: 'offer', name: 'Offer', stages: ['offer', 'accepted'], drop: 'offer' },
  { id: 'finished', name: 'Finished', stages: ['rejected', 'withdrawn'], drop: 'rejected' },
];

/** The lane an application's stage sits in. */
export const laneOf = (status) => (LANES.find((l) => l.stages.includes(status)) || LANES[0]).id;

/**
 * The stage an application gets when it lands in `laneId`, or null when it's
 * already there. Back into Interested, one with a packet is Ready to send.
 */
export function dropStatus(app, laneId) {
  const lane = LANES.find((l) => l.id === laneId);
  if (!lane || lane.stages.includes(app.status)) return null;
  if (lane.id === 'interested') return app.packet ? 'ready' : 'preparing';
  return lane.drop;
}

/** The next lane forward for the card's Move button (Interested → Applied → Interview → Offer), or null. */
export function nextLane(status) {
  const order = ['interested', 'applied', 'interview', 'offer'];
  const i = order.indexOf(laneOf(status));
  return i >= 0 && i < order.length - 1 ? LANES.find((l) => l.id === order[i + 1]) : null;
}

/** The dossier's stepper: five steps, each a stage it moves the application to. */
export const STEPS = [
  { id: 'found', name: 'Found', status: 'preparing' },
  { id: 'packet', name: 'Packet ready', status: 'ready' },
  { id: 'applied', name: 'Applied', status: 'applied' },
  { id: 'interview', name: 'Interview', status: 'interview' },
  { id: 'offer', name: 'Offer', status: 'offer' },
];
const STEP_AT = { preparing: 0, ready: 1, applied: 2, received: 2, screening: 3, interview: 3, offer: 4, accepted: 4 };
/** Which step an application is on (0-4), or -1 when it ended (not moving forward, withdrawn). */
export const stepOf = (status) => STEP_AT[status] ?? -1;
