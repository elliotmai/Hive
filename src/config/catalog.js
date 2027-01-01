import { APPS } from './apps.js';
import { resolveApp } from './channel.js';
import { isMade, madeEntries } from './made.js';

/**
 * Every app Hive can put on the home screen.
 *
 *   url       where it opens. null = not deployed yet, so its icon says so.
 *   color     icon tile colour.
 *   glyph     key into src/hive/glyphs.jsx.
 *   audience  who can add it once Hive has accounts:
 *               anyone     any Hive user
 *               household  people in your household
 *               owner      only you
 *               invite     only people you invite (Our Den is for two)
 *   native    built into Hive itself instead of opened in a frame.
 *   shortcuts quick actions in the long-press menu: [{ label, path }], opened
 *             at that path inside the app.
 *   session   true = the app lives outside flyingdoublemranch.com, where Hive's sign-in
 *             cookie can't reach, but uses the same accounts: Hive hands its frame the
 *             sign-in (bridge.js, `hive:session`). Only for an app of ours at a fixed address.
 *   screenHidden  true = never shown on a household screen (Eli, 2027-01-01: Journal, Side Quest, Finances).
 *   personal  true = only data-track names are recorded for it, never labels (Insights:
 *             journal, drinks, notes, anything holding someone's own content). The usage
 *             server reads this, so a new personal app is one flag.
 *   trackAs   this tile is another app's screen (Let's Eat is KitchenHub): Insights
 *             counts it there.
 *   noTrack   a reason this app deliberately has no tracking script. Insights shows
 *             it as left out on purpose instead of as a gap.
 *   frame     false = always opens in its own tab: for an app that refuses
 *             to be shown inside another site. None do today; each app's
 *             frame-ancestors lists Hive (checked 2026-11-25).
 *
 *   made      true = made in Live Canvas and read from the database (made.js), never
 *             written here. It gets no pass and no sign-in from Hive.
 *
 * Apps with no `frame` key open inside Hive, with "Open in its own tab" always
 * one tap away. Each app's own sign-in still applies until the shared Hive
 * sign-in lands (step 2 in README).
 */
export const CATALOG = {
  board: { name: 'Fridge Board', color: '#2f7a4a', glyph: 'board', audience: 'household', native: true, blurb: 'Chores, meals, shopping, trips and breeding on one screen.' },
  settings: { name: 'Settings', color: '#8e8e93', glyph: 'gear', audience: 'anyone', native: true, blurb: 'Your Hive account, wallpaper, and how the home screen looks.' },
  // hive: signs you in with your Hive account (a pass), inside Hive and on its
  // own address. Its sign-in cookie is fine in Hive's frame: the same site.
  galaxyfarm: { name: 'GalaxyFarm', url: APPS.galaxyfarm.url, hive: true, start: '/admin', color: '#3d6b2f', glyph: 'barn', audience: 'household', blurb: 'Cattle, flocks, chores and the housesitter guide.',
    shortcuts: [{ label: 'Chores', path: APPS.galaxyfarm.paths.chores }, { label: 'Housesitter guide', path: APPS.galaxyfarm.paths.housesitter }] },
  znt: { name: 'ZNT', url: APPS.znt.url, color: '#8a3f2c', glyph: 'cow', audience: 'household', blurb: 'Breeding groups, heat tracking and feeding.' },
  cattlegraph: { name: 'Cattle Graph', url: 'https://cattle.flyingdoublemranch.com', color: '#5c3f52', glyph: 'graph', audience: 'household', blurb: 'Pedigrees across every breed association.' },
  kitchenhub: { name: 'KitchenHub', url: APPS.kitchenhub.url, color: '#9c3a5c', glyph: 'pot', audience: 'anyone', blurb: 'What is in the fridge, meal plans and shopping.',
    shortcuts: [{ label: 'Shopping list', path: APPS.kitchenhub.paths.shopping }, { label: 'Meal plan', path: APPS.kitchenhub.paths.mealPlan }, { label: 'Events', path: APPS.kitchenhub.paths.events }, { label: 'What’s in the fridge', path: APPS.kitchenhub.paths.inventory }] },
  // Let's Eat is part of KitchenHub now: the tile opens KitchenHub's events.
  letseat: { name: "Let's Eat", trackAs: 'kitchenhub', url: `${APPS.kitchenhub.url}${APPS.kitchenhub.paths.events}`, color: '#c2553a', glyph: 'fork', audience: 'anyone', blurb: 'Holiday meals and shopping by store, in KitchenHub.' },
  pool: { name: 'House Sensors', url: 'https://sensors.flyingdoublemranch.com', color: '#1f7fa6', glyph: 'thermo', audience: 'household', blurb: 'Live temperature and humidity from sensors around the house.' },
  // hive: existing Property Care accounts sign in with Hive (inside Hive and on its own address).
  property: { name: 'Property Care', url: 'https://landlord-property-maintenance.netlify.app', hive: true, color: '#56606b', glyph: 'wrench', audience: 'anyone', blurb: 'Work orders for landlords and residents.' },
  ourden: { name: 'Our Den', url: 'https://den.flyingdoublemranch.com', color: '#4b3b78', glyph: 'moon', audience: 'invite', personal: true, blurb: 'A private space for two, across the distance.' },
  wander: { name: 'Wander', url: APPS.wander.url, color: '#2c5e9e', glyph: 'plane', audience: 'anyone', face: true, blurb: 'Trips, itineraries and live flights.' },
  // hive: signs you in with your Hive account when opened inside Hive.
  aerologger: { name: 'AeroLogger', url: 'https://aero-logger.com', hive: true, color: '#3b6f8f', glyph: 'binoculars', audience: 'anyone', blurb: 'Log the aircraft you spot.' },
  // hive: signs you in with your Hive account when opened inside Hive.
  learnleaf: { name: 'LearnLeaf', url: APPS.learnleaf.url, hive: true, color: '#355147', glyph: 'leaf', audience: 'anyone', blurb: 'Tasks, subjects and projects for school and life.',
    shortcuts: [{ label: 'Tasks', path: APPS.learnleaf.paths.tasks }] },
  journal: { name: 'Journal Together', screenHidden: true, url: 'https://journal.flyingdoublemranch.com', color: '#8a5a44', glyph: 'book', audience: 'anyone', personal: true, blurb: 'A shared journal.' },
  stimultrack: { name: 'StimulTrack', url: 'https://stimul.flyingdoublemranch.com', color: '#6b4226', glyph: 'cup', audience: 'anyone', personal: true, blurb: 'How much caffeine is in you right now.' },
  alcohol: { name: 'Drink Tracker', url: 'https://drinks.flyingdoublemranch.com', color: '#8e2f3c', glyph: 'glass', audience: 'anyone', personal: true, face: true, blurb: 'Track drinks over time.' },
  sidequest: { name: 'Side Quest', screenHidden: true, url: 'https://sidequest.flyingdoublemranch.com', color: '#c2603a', glyph: 'dice', audience: 'anyone', blurb: 'Points games for trips, game days and hangouts.' },
  // Hive Brain: every Claude session and agent the household's work reports, and what they've learned.
  brain: { name: 'Brain', url: 'https://hive-brain-six.vercel.app', session: true, color: '#2b2f5e', glyph: 'orbit', audience: 'household', blurb: 'Every Claude session and agent at work, what needs you, usage, and what the brain knows.' },
  // Insights: how the household uses Hive and its apps (public/hive-track.js). Actions only, never what anyone typed.
  insights: { name: 'Insights', url: 'https://hive-insights.vercel.app', session: true, color: '#2a5890', glyph: 'chart', audience: 'owner', blurb: 'Which screens and buttons get used, the paths people take, and what gets in their way.' },
  // Finances: personal (each person sees only their own). Its first section reads your own email accounts
  // for subscriptions and ways to save (netlify/lib/finances.mjs). Never tracked by name, never in Hive Brain.
  finances: { name: 'Finances', screenHidden: true, url: 'https://hive-finances.vercel.app', session: true, color: '#0e5c55', glyph: 'wallet', audience: 'anyone', personal: true, blurb: 'Your subscriptions and recurring bills, found in your email, and where you could pay less.' },
  // Calendar: every linked Google account's calendars in one place (Settings, Linked Google accounts).
  // Your own accounts are yours; another person's show only if they turned the household switch on.
  calendar: { name: 'Calendar', url: 'https://hive-calendar-psi.vercel.app', session: true, face: true, color: '#2f5fb3', glyph: 'calendar', audience: 'anyone', personal: true, blurb: 'Every Google calendar you have linked, and the household\'s shared ones, in one week view.' },
  // Tasks: Hive's own list, kept in step with Google Tasks on the accounts linked in Settings.
  hivetasks: { name: 'Tasks', url: 'https://hive-tasks-weld.vercel.app', session: true, face: true, color: '#b5473a', glyph: 'tasklist', audience: 'anyone', personal: true, blurb: 'Your to-dos, kept in step with Google Tasks on every account you linked. Type one to add it.' },
  // Notes: your own notes and checklists, private unless you share a note with the household.
  notes: { name: 'Notes', url: 'https://hive-notes-bay.vercel.app', session: true, face: true, color: '#2c7a54', glyph: 'note', audience: 'anyone', personal: true, blurb: 'Notes and checklists with labels and search. Private until you share one with the household.' },
  // Folks: a private memory of the people who matter: dates, what they told you, gift ideas and what you gave.
  // Yours alone; reminders go out through Hive notifications.
  // Job Search: personal (each person sees only their own). Reads your job emails and company boards, scores roles,
  // pings your phone, writes application packets, tracks status (netlify/lib/jobs.mjs). Never tracked by name, never in Hive Brain.
  jobs: { name: 'Job Search', url: 'https://hive-jobs.vercel.app', session: true, face: true, color: '#8c2f39', glyph: 'briefcase', audience: 'anyone', personal: true, blurb: 'Roles that fit you, found in your job emails and company boards, with every application tracked.' },
  folks: { name: 'Folks', url: 'https://hive-folks.vercel.app', session: true, face: true, color: '#c8532a', glyph: 'people', audience: 'anyone', personal: true, blurb: 'Birthdays, what people told you, gift ideas, and a nudge to reach out. Private to you.' },
  // Land: look for land and homes against rules you set (acres, barns, price, how far from work or a job).
  // Yours alone. Listings are pasted in (listing sites forbid scraping); public maps add drive times and flood zones.
  land: { name: 'Land', url: 'https://hive-land.vercel.app', session: true, face: true, color: '#2b6a3a', glyph: 'map', audience: 'anyone', personal: true, blurb: 'Find land and homes that fit what you want, and how far each is from work or a job. Private to you.' },
  // Flight Watch: watches flights on airlines you pick between places you pick, finds events worth flying to, checks everyone's
  // calendar, pings your phone, and builds a Wander trip once you approve. Never books or buys anything (netlify/lib/hiveFlights.mjs).
  flights: { name: 'Flight Watch', url: 'https://hive-flights-pi.vercel.app', session: true, face: true, color: '#2a5890', glyph: 'plane', audience: 'anyone', personal: true, blurb: 'Watches flights on the airlines you pick, finds events worth a trip, checks calendars, and builds a Wander trip when you approve.' },
  // Auction Watch: watches auction sites (Nellis first) for things you describe in your own words, judges lots by meaning, and pings your phone.
  // Never bids or buys (netlify/lib/hiveAuctionsFind.mjs).
  auctions: { name: 'Auction Watch', url: 'https://hive-auctions.vercel.app', session: true, face: true, color: '#0e7c7b', glyph: 'gavel', audience: 'anyone', personal: true, blurb: 'Watches auction sites for things you describe in your own words, and pings your phone about good fits. Never bids.' },
  // Workshop: Claude's side projects and ideas (brain.workshop), logged by Claude sessions through the Hive Brain connector.
  // You answer with taps. Also shown on the Hive TV.
  workshop: { name: 'Workshop', url: 'https://hive-workshop-five.vercel.app', session: true, color: '#4b43b8', glyph: 'flask', audience: 'household', blurb: 'Wren’s house: a room for its interests, journal, mood, projects, mind map and asks, with its pictures on the wall and a chat in the living room.' },
  // Live Canvas: Eli and a team of AI agents build apps together on the real running app (repo live-canvas, on Vercel).
  canvas: { name: 'Live Canvas', noTrack: 'it shows other apps while they are being built', url: 'https://live-canvas-eta.vercel.app', session: true, color: '#0f4f55', glyph: 'cursor', audience: 'owner', blurb: 'Build apps with a team of agents, on the real running app, and watch every team on the factory floor.',
    shortcuts: [{ label: 'Factory floor', path: '/watch' }] },
  muster: { name: 'Muster', noTrack: 'its own test forbids outside scripts', url: 'https://muster.flyingdoublemranch.com', color: '#24292f', glyph: 'pulse', audience: 'owner', blurb: 'Every project you have going, and what Claude is waiting on.' },
  // Ticket Booth's form: report a bug or ask for a feature in any app. Each
  // ticket then shows in Hive Brain as a session (there is no admin page).
  feedback: { name: 'Feedback', url: 'https://tickets.flyingdoublemranch.com/', color: '#6b6f76', glyph: 'ticket', audience: 'owner', blurb: 'Report a bug or ask for a feature in any app. Follow it in Brain.' },
};

// On a dev or sandbox Hive (config/channel.js) each app opens its branch deploy.
// `version` is what an app really runs here ('prod' for an app with no branch deploy).
for (const [id, a] of Object.entries(CATALOG)) {
  if (!a.url || a.native) continue;
  const r = resolveApp(id, a.url);
  a.prodUrl = a.url;
  a.url = r.url;
  a.version = r.version;
}

export const AUDIENCE = {
  anyone: 'Anyone',
  household: 'Household',
  owner: 'Only you',
  invite: 'By invite',
};

export const appIds = Object.keys(CATALOG);
/** The app ids a home screen may show: a household screen leaves out the apps marked screenHidden. */
export const appIdsFor = (onScreen) => (onScreen ? appIds.filter((id) => !CATALOG[id].screenHidden) : appIds);

/** Used to name a new folder: two apps from the same group get its name. */
export const GROUPS = {
  Farm: ['board', 'galaxyfarm', 'znt', 'cattlegraph'],
  Kitchen: ['kitchenhub', 'letseat'],
  Home: ['pool', 'property'],
  Travel: ['wander', 'aerologger', 'flights'],
  Together: ['ourden', 'journal', 'sidequest'],
  Health: ['stimultrack', 'alcohol'],
  Money: ['finances', 'jobs'],
  Plan: ['calendar', 'hivetasks', 'notes', 'folks', 'land', 'auctions'],
  School: ['learnleaf'],
  Tools: ['brain', 'workshop', 'insights', 'canvas', 'muster', 'feedback', 'settings'],
  'Made here': [], // apps made in Live Canvas (setMadeApps)
};

/**
 * Put the apps made in Live Canvas in the catalog, replacing the ones there
 * before. Everything reads CATALOG and appIds when it draws, so whoever calls
 * this draws again after. True when something changed.
 */
export function setMadeApps(rows) {
  const next = madeEntries(rows);
  const now = Object.fromEntries(Object.entries(CATALOG).filter(([id]) => isMade(id)));
  if (JSON.stringify(now) === JSON.stringify(next)) return false;
  Object.keys(now).forEach((id) => delete CATALOG[id]);
  Object.assign(CATALOG, next);
  appIds.splice(0, appIds.length, ...Object.keys(CATALOG));
  GROUPS['Made here'].splice(0, Infinity, ...Object.keys(next));
  return true;
}

export function folderName(a, b) {
  return Object.entries(GROUPS).find(([, ids]) => ids.includes(a) && ids.includes(b))?.[0] ?? 'Folder';
}

/** An app as it shows on this home screen: its own name, color and glyph, or yours. */
export function appLook(id, custom = {}) {
  const a = CATALOG[id] || {};
  const c = custom[id] || {};
  return { name: c.name || a.name || id, color: c.color || a.color || '#777', glyph: c.glyph || a.glyph };
}

/**
 * Where a shortcut path goes: an absolute URL as is, else under the app's own
 * address. With no path, the app's `start` page (its owner view), if it has one.
 */
export function appUrl(id, path = '') {
  const a = CATALOG[id];
  if (!a?.url) return null;
  path = path || a.start || '';
  if (/^https?:\/\//.test(path)) return path;
  try { return new URL(path || '', a.url.endsWith('/') ? a.url : `${a.url}/`).href.replace(/\/$/, path ? '' : '/'); } catch { return a.url; }
}

/**
 * Whether an app opens in its own tab rather than inside Hive. Everything
 * opens inside Hive unless you choose otherwise: per app (`look.external[id]`
 * true, from press-and-hold) or for all apps ("Open apps inside Hive" off).
 * `frame: false` is for an app that refuses to be shown inside another site.
 */
export function opensInTab(id, look = {}) {
  const a = CATALOG[id] || {};
  if (!a.url || a.native) return false;
  if (a.frame === false || look.inside === false) return true;
  return look.external?.[id] === true;
}
