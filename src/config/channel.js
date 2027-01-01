/**
 * Which version of Hive this is, and which version of each app it opens.
 *
 *   prod     hive.flyingdoublemranch.com and everything else: the apps' production addresses.
 *   dev      dev--fridge-board-7u23.netlify.app (Netlify's branch deploy of Hive's `dev` branch):
 *            every app opens its own `dev` branch deploy, dev--<site>.netlify.app.
 *   sandbox  sandbox--fridge-board-7u23.netlify.app: the same, with each app's `sandbox` branch.
 *
 * Read from the address the page is on, so the same code serves all three and
 * nothing has to be set in Netlify. (Netlify functions have no `location`, so
 * they always say prod.) An app with no branch deploy (not on Netlify, or
 * not on a branch workflow) keeps its production address and is marked so.
 *
 * Dev and sandbox apps share production's databases and sign-in: this changes
 * which CODE runs, not which DATA. docs/dev-hive.md has the details.
 */
export const HIVE_SITE = 'fridge-board-7u23';

/** Each app's Netlify site name (not its custom domain). Not listed = no branch deploy. */
export const APP_SITES = {
  galaxyfarm: 'galaxyfarm',
  znt: 'zntmanager',
  cattlegraph: 'cattle-registrations',
  kitchenhub: 'mykitchenhub',
  letseat: 'mykitchenhub',
  pool: 'pool-heater-monitor',
  property: 'landlord-property-maintenance',
  ourden: 'ourden',
  wander: 'wander-tripplanner',
  learnleaf: 'learnleaf-organizer',
  journal: 'journaltogether',
  alcohol: 'alcoholtracker',
  sidequest: 'side-quest-games',
  muster: 'muster-dashboard',
  feedback: 'ticketbooth',
  // aerologger: GitHub Pages, one version only. stimultrack: no dev deploy.
};

/** Apps not on Netlify that still have a development version. Both preview Hives open that one: they share its database. */
export const APP_PREVIEWS = {
  canvas: 'https://live-canvas-git-dev-elliotmais-projects.vercel.app',
  hivetasks: 'https://hive-tasks-git-dev-elliotmais-projects.vercel.app',
  calendar: 'https://hive-calendar-git-dev-elliotmais-projects.vercel.app',
  notes: 'https://hive-notes-git-dev-elliotmais-projects.vercel.app',
  folks: 'https://hive-folks-git-dev-elliotmais-projects.vercel.app',
  finances: 'https://hive-finances-git-dev-elliotmais-projects.vercel.app',
  jobs: 'https://hive-jobs-git-dev-elliotmais-projects.vercel.app',
  land: 'https://hive-land-git-dev-elliotmais-projects.vercel.app',
  brain: 'https://hive-brain-git-dev-elliotmais-projects.vercel.app',
  workshop: 'https://hive-workshop-git-dev-elliotmais-projects.vercel.app',
  insights: 'https://hive-insights-git-dev-elliotmais-projects.vercel.app',
  flights: 'https://hive-flights-git-dev-elliotmais-projects.vercel.app',
  auctions: 'https://hive-auctions-git-dev-elliotmais-projects.vercel.app',
};

/** 'dev', 'sandbox' or 'prod', from a host name. */
export function channelOf(host = typeof location === 'undefined' ? '' : location.hostname) {
  const m = new RegExp(`^(dev|sandbox)--${HIVE_SITE}\\.netlify\\.app$`).exec(host || '');
  return m ? m[1] : 'prod';
}

/** On localhost only, `?channel=dev` (or sandbox) tries the dev Hive; it sticks for the tab. */
function localOverride() {
  if (typeof location === 'undefined' || !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return null;
  try {
    const q = new URLSearchParams(location.search).get('channel');
    if (q === 'dev' || q === 'sandbox' || q === 'prod') sessionStorage.setItem('hive.channel', q);
    return sessionStorage.getItem('hive.channel');
  } catch { return null; }
}

export const CHANNEL = localOverride() || channelOf();
export const isPreview = CHANNEL !== 'prod';

/** A site's branch-deploy origin: https://dev--mykitchenhub.netlify.app */
export const branchOrigin = (channel, site) => `https://${channel}--${site}.netlify.app`;

/** Both preview origins of Hive itself, which apps and the server accept. */
export const HIVE_PREVIEW_ORIGINS = ['dev', 'sandbox'].map((c) => branchOrigin(c, HIVE_SITE));

/**
 * The address an app opens at on this Hive, and what that means.
 * Returns { url, version } where version is the channel the app really runs
 * ('prod' on the real Hive, or for an app with no branch deploy).
 */
export function resolveApp(id, prodUrl, channel = CHANNEL) {
  const site = APP_SITES[id];
  if (channel === 'prod' || !prodUrl) return { url: prodUrl, version: 'prod' };
  if (APP_PREVIEWS[id]) return { url: APP_PREVIEWS[id], version: 'dev' };
  if (!site) return { url: prodUrl, version: 'prod' };
  try {
    const u = new URL(prodUrl);
    return { url: `${branchOrigin(channel, site)}${u.pathname === '/' ? '' : u.pathname}${u.search}${u.hash}` || prodUrl, version: channel };
  } catch {
    return { url: prodUrl, version: 'prod' };
  }
}

/** Server side: is `origin` the `dev` or `sandbox` branch deploy of this app's site? */
export function isPreviewOriginOf(id, origin) {
  const site = APP_SITES[id];
  return Boolean(site) && ['dev', 'sandbox'].some((c) => branchOrigin(c, site) === origin);
}
