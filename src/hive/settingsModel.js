/**
 * Settings written as sentences (Settings.jsx): the choices each tappable slot
 * offers, the pages one tap in, and the search that stands in for Ask there.
 * Pure, so it can be tested without a browser.
 */

export const hourText = (h) => (h === 0 ? '12 am' : h === 12 ? 'noon' : h < 12 ? `${h} am` : `${h - 12} pm`);

export const START_CHOICES = [['home', 'the home screen'], ['board', 'Fridge Board'], ['clock', 'the clock']];
export const HOME_CHOICES = [['map', 'the map'], ['icons', 'app icons']];
export const IDLE_CHOICES = [['clock', 'the clock'], ['board', 'Fridge Board'], ['off', 'stay put']];
export const THEME_CHOICES = [['light', 'light'], ['dark', 'dark']];
/** When a light Fridge Board goes dark at night (until 6 am); 'none' keeps it light. */
export const NIGHT_CHOICES = [['none', 'day and night'], ...[19, 20, 21, 22, 23].map((h) => [String(h), `from ${hourText(h)} to 6 am`])];
export const QUIET_FROM = [17, 18, 19, 20, 21, 22, 23, 0];
export const QUIET_UNTIL = [5, 6, 7, 8, 9, 10];

/** The pages one tap in, grouped as before: Account, Household, Connected, This device. */
export const PAGES = {
  account: { title: 'Account', words: 'sign in out password email name profile log' },
  household: { title: 'Household', words: 'people family members invite code join leave event partners share' },
  screen: { title: 'Household screen', words: 'fridge tablet shared device screen code kitchen' },
  google: { title: 'Google Calendar & Tasks', words: 'google calendar tasks connect events' },
  gaccounts: { title: 'Linked Google accounts', words: 'google accounts link calendar tasks notes gmail patch plug cables household share ranch unlink' },
  email: { title: 'Email to drafts', words: 'gmail email orders bookings receipts groceries flights hotels drafts inbox' },
  notify: { title: 'Phone notifications', words: 'ntfy phone notifications push alerts quiet hours app keys reminders' },
  brain: { title: 'Brain keys', words: 'brain keys claude agent report computer' },
  usage: { title: 'Help improve the apps', words: 'usage tracking analytics privacy forget improve' },
  device: { title: 'Home screen', words: 'home layout reset opens start idle theme dark light behavior' },
};

/** Things search finds besides pages: the sentences and the home-screen tools. */
export const EXTRAS = [
  { id: 's:start', kind: 'sentence', title: 'Open Hive to…', words: 'open start launch first opens' },
  { id: 's:home', kind: 'sentence', title: 'Home shows the map or app icons', words: 'map icons home islands grid' },
  { id: 's:idle', kind: 'sentence', title: 'When nobody touches this screen', words: 'idle clock screensaver left alone timeout' },
  { id: 's:theme', kind: 'sentence', title: 'Light or dark', words: 'dark light night dim mode fridge board' },
  { id: 's:quiet', kind: 'sentence', title: 'Hold phone notifications overnight', words: 'quiet hours night notifications overnight sleep' },
  { id: 'look', kind: 'tool', title: 'Theme & home screen', words: 'theme themes rain city look wallpaper colors photo icons columns dock badges clock dim painted original classic' },
  { id: 'edit', kind: 'tool', title: 'Edit home screen', words: 'move arrange icons widgets edit' },
];

const words = (s) => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Settings search: every word typed must start a word of the title or its
 * keywords. Title hits come first. `pages` limits pages to those shown here;
 * `sentences` limits sentence hits to those shown.
 */
export function searchSettings(query, { pages = Object.keys(PAGES), sentences = [], tools = true } = {}) {
  const q = words(query);
  if (!q.length) return [];
  const items = [
    ...pages.filter((p) => PAGES[p]).map((p) => ({ id: p, kind: 'page', title: PAGES[p].title, words: PAGES[p].words })),
    ...EXTRAS.filter((e) => (e.kind === 'sentence' ? sentences.includes(e.id.slice(2)) : tools)),
  ];
  const hits = [];
  for (const it of items) {
    const t = words(it.title);
    const all = [...t, ...words(it.words)];
    if (!q.every((w) => all.some((a) => a.startsWith(w)))) continue;
    const inTitle = q.filter((w) => t.some((a) => a.startsWith(w))).length;
    hits.push({ ...it, score: inTitle });
  }
  return hits.sort((a, b) => b.score - a.score);
}
