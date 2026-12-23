/**
 * Apps made in Live Canvas. They are not in the catalog's code: each one that
 * has gone live is read from the database (core.canvas_home) and joins the
 * catalog as `made:<id>`, so a new app is in Hive the moment it has an address.
 *
 * An app in here is only ever opened. It never gets a Hive pass or the Hive
 * sign-in from Hive (no `hive`, no `session`): agents wrote it, and nobody reviewed that.
 */

const COLORS = ['#0f5c63', '#8a3b52', '#2f5d8a', '#5b4a8c', '#3f6b3a', '#a14a2f', '#44546a', '#7a3f6d', '#1f6f5c', '#9a3a3a'];

// The first word found in the name (then in what it's about) picks the picture. All are glyphs Hive already has.
const PICTURES = [
  ['paw', /\b(eggs?|chickens?|hens?|coop|flock|dogs?|cats?|pets?|puppy|vet)\b/],
  ['cow', /\b(cows?|cattle|calf|calves|herd|bulls?|heifers?)\b/],
  ['bird', /\b(birds?)\b/],
  ['plant', /\b(plants?|garden|seeds?|flowers?)\b/],
  ['tree', /\b(trees?|orchard|woods)\b/],
  ['cart', /\b(shop|shopping|store|grocer\w*|orders?|sales?)\b/],
  ['pot', /\b(recipes?|cook\w*|kitchen|bak\w+|meals?|dinner)\b/],
  ['drop', /\b(water\w*|rain|pool|irrigation)\b/],
  ['thermo', /\b(weather|temperature|heat)\b/],
  ['wallet', /\b(money|budget|bills?|expenses?|spend\w*|invoices?)\b/],
  ['calendar', /\b(calendar|schedule|dates?|events?|booking)\b/],
  ['tasklist', /\b(tasks?|to-?dos?|chores?|checklist|list)\b/],
  ['chart', /\b(count\w*|track\w*|stats?|scores?|log)\b/],
  ['note', /\b(notes?|journal|diary)\b/],
  ['book', /\b(books?|reading|study|learn\w*)\b/],
  ['dice', /\b(games?|play|quiz|puzzle)\b/],
  ['music', /\b(music|songs?|band|playlist)\b/],
  ['camera', /\b(photos?|pictures?|camera)\b/],
  ['car', /\b(cars?|truck|miles?|drive|trailer|gas)\b/],
  ['plane', /\b(trips?|travel|flights?)\b/],
  ['gift', /\b(gifts?|birthdays?|presents?)\b/],
  ['heart', /\b(health|workout|fitness|gym|steps)\b/],
  ['people', /\b(people|family|friends?|team|customers?)\b/],
  ['wrench', /\b(repairs?|tools?|equipment|parts?|maintenance)\b/],
  ['box', /\b(inventory|stock|storage|packing)\b/],
  ['home', /\b(house|home|room)\b/],
];

const pictureFor = (name, about) => {
  for (const text of [name, about]) {
    const hit = PICTURES.find(([, re]) => re.test(String(text || '').toLowerCase()));
    if (hit) return hit[0];
  }
  return 'cursor';
};

const colorFor = (id) => COLORS[[...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];

/** An address Hive will open: the ranch's own domain or Vercel's, https, nothing after it. */
const ADDRESS = /^https:\/\/[a-z0-9-]+\.(flyingdoublemranch\.com|vercel\.app)$/;

export const isMade = (id) => String(id).startsWith('made:');

/** The database's rows as catalog entries: `{ 'made:<id>': entry }`. Anything malformed is left out. */
export function madeEntries(rows) {
  const out = {};
  for (const r of Array.isArray(rows) ? rows : []) {
    const name = String(r?.name || '').trim().slice(0, 60);
    if (!/^[\w-]{1,64}$/.test(String(r?.id || '')) || !name || !ADDRESS.test(String(r?.url || ''))) continue;
    out[`made:${r.id}`] = {
      name, url: r.url, prodUrl: r.url, version: 'prod', made: true,
      color: colorFor(String(r.id)), glyph: pictureFor(name, r.about), audience: 'owner',
      noTrack: 'it was made in Live Canvas and only sends what you type to itself',
      blurb: String(r.about || '').trim().slice(0, 160) || 'Made in Live Canvas.',
    };
  }
  return out;
}
