/*
 * The chatbot's tools against a real database with every migration loaded:
 * acting as a person through `hive_actor`, drafts, confirming once, and the
 * apps' own guards. Skipped unless HIVE_TEST_DATABASE_URL names a superuser
 * connection to such a database (supabase/tests/run.sh's, kept), e.g.
 *   HIVE_TEST_DATABASE_URL=postgres://postgres@localhost/hive_test
 * The test sets hive_actor's password and logs in as it, the way the site does.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { callAction, contextFor } from './actions/index.mjs';
import { commitWander } from './actions/wander.mjs';
import { makeKeys } from './hiveAssertion.mjs';

const URL_ = process.env.HIVE_TEST_DATABASE_URL;
const skip = !URL_ && 'set HIVE_TEST_DATABASE_URL to run against a database';

const ELI = 'c0c0c0c0-0000-0000-0000-000000000001';
const NATE = 'c0c0c0c0-0000-0000-0000-000000000002';
const OBI = 'c0c0c0c0-0000-0000-0000-000000000003';
const EVE = 'c0c0c0c0-0000-0000-0000-000000000004';
const HOME = 'c0c0c0c0-0000-0000-0000-0000000000aa';
const person = (uid, name) => ({ uid, email: `${name.toLowerCase()}@example.com`, email_verified: true, name });

let admin, actor;
async function setup() {
  admin = postgres(URL_, { onnotice: () => {} });
  await admin`alter role hive_actor password 'test-only-password'`;
  // hive_actor logs in with its password over TCP, as on the site.
  const [{ db }] = await admin`select current_database() as db`;
  actor = postgres({ host: process.env.HIVE_TEST_ACTOR_HOST || '127.0.0.1', port: 5432, database: db, username: 'hive_actor', password: 'test-only-password', prepare: false, onnotice: () => {} });
  await admin`delete from wander.docs where id in ('chat-e1', 'chat-s1') or trip_id = 'chat-t1' or data ->> 'created_by' like 'c0c0c0c0-%' or data ->> 'trip_id' in (select id from wander.docs where collection = 'trips' and data ->> 'created_by' like 'c0c0c0c0-%') or (collection = 'profiles' and id like 'c0c0c0c0-%')`;
  await admin`delete from brain.drafts where user_id::text like 'c0c0c0c0-%'`;
  await admin`delete from kitchen.docs where household_id = ${HOME}`;
  await admin`delete from core.households where id = ${HOME}`;
  await admin`delete from auth.users where id::text like 'c0c0c0c0-%'`;
  for (const [id, name] of [[ELI, 'Eli'], [NATE, 'Nate'], [OBI, 'Obi'], [EVE, 'Eve']]) {
    await admin`insert into auth.users (id, email, email_confirmed_at) values (${id}, ${`${name.toLowerCase()}@example.com`}, now())`;
    await admin`insert into wander.docs (collection, id, data) values ('profiles', ${id}, ${admin.json({ full_name: name, email: `${name.toLowerCase()}@example.com` })})`;
  }
  const docs = [
    ['trips', 'chat-t1', { name: 'Lisbon', destination: 'Lisbon, Portugal', start_date: '2027-03-12', end_date: '2027-03-19', timezone: 'Europe/Lisbon', created_by: ELI }],
    ['trip_members', 'chat-m1', { trip_id: 'chat-t1', user_id: ELI, role: 'owner' }],
    ['trip_members', 'chat-m2', { trip_id: 'chat-t1', user_id: NATE, role: 'member' }],
    ['trip_observers', 'chat-o1', { trip_id: 'chat-t1', user_id: OBI, added_by: ELI, scope: {} }],
  ];
  for (const [c, id, d] of docs) await admin`insert into wander.docs (collection, id, data) values (${c}, ${id}, ${admin.json(d)})`;
  await admin`insert into core.households (id, name, created_by) values (${HOME}, 'Home', ${ELI})`;
  await admin`insert into core.household_members (household_id, user_id, role) values (${HOME}, ${ELI}, 'owner'), (${HOME}, ${NATE}, 'member')`;
  await admin`insert into kitchen.docs (household_id, path, data) values
    (${HOME}, 'recipes/r1', ${admin.json({ name: 'Garlic Butter Shrimp', tags: ['seafood', 'dinner'], ingredients: [{ name: 'shrimp' }] })}),
    (${HOME}, 'recipes/r2', ${admin.json({ name: 'Beef Chili', tags: ['beef'], ingredients: [{ name: 'ground beef' }] })})`;
}

const ready = skip ? null : setup();
after(async () => { await actor?.end(); await admin?.end(); });

const run = async (who, name, args) => {
  await ready;
  const out = await callAction(name, args, { person: who, context: (p) => contextFor(p, { db: () => actor }) });
  return { text: out.content[0].text, error: out.isError === true };
};
const draftId = (t) => /Draft id: ([0-9a-f-]{36})/.exec(t)?.[1];

const flight = { trip_id: 'chat-t1', travelers: ['me', 'Nate'], number: 'AA1234', from: 'DFW', to: 'LIS', depart_at: '2027-03-12T07:05', depart_tz: 'America/Chicago', arrive_at: '2027-03-12T21:40', arrive_tz: 'Europe/Lisbon' };

test('each person sees only their own trips', { skip }, async () => {
  assert.match((await run(person(ELI, 'Eli'), 'wander_trips', {})).text, /Lisbon.*you travel[\s\S]*travelers: Eli, Nate/);
  assert.match((await run(person(OBI, 'Obi'), 'wander_trips', {})).text, /you follow it/);
  assert.match((await run(person(EVE, 'Eve'), 'wander_trips', {})).text, /No upcoming/);
});

test('a flight is drafted, saved once on confirm, and logged with an undo', { skip }, async () => {
  const eli = person(ELI, 'Eli');
  const d = await run(eli, 'wander_add_travel', flight);
  assert.equal(d.error, false, d.text);
  const id = draftId(d.text);
  assert.ok(id, d.text);
  assert.equal((await admin`select count(*)::int as n from wander.docs where collection = 'trip_legs' and trip_id = 'chat-t1'`)[0].n, 0, 'nothing saved by a draft');

  // Someone else can't confirm Eli's draft.
  assert.match((await run(person(EVE, 'Eve'), 'confirm', { draft_id: id })).text, /No draft/);

  const c = await run(eli, 'confirm', { draft_id: id });
  assert.match(c.text, /Added to Wander: Flight AA1234 on "Lisbon"/);
  const legs = await admin`select data from wander.docs where collection = 'trip_legs' and trip_id = 'chat-t1'`;
  assert.equal(legs.length, 1);
  assert.deepEqual(legs[0].data.traveler_ids, [ELI, NATE]);
  assert.equal(legs[0].data.created_by, ELI);
  const [log] = await admin`select data from wander.docs where collection = 'trip_activity' and trip_id = 'chat-t1'`;
  assert.equal(log.data.actor_name, 'Eli');
  assert.equal(log.data.undo.ops[0].collection, 'trip_legs');

  const again = await run(eli, 'confirm', { draft_id: id });
  assert.match(again.text, /Added to Wander/, 'a second confirm answers with what it did');
  assert.equal((await admin`select count(*)::int as n from wander.docs where collection = 'trip_legs' and trip_id = 'chat-t1'`)[0].n, 1);
  const [draft] = await admin`select committed_at, result from brain.drafts where id = ${id}`;
  assert.ok(draft.committed_at && draft.result);

  // The same flight drafted again is flagged as already there.
  assert.match((await run(eli, 'wander_add_travel', flight)).text, /Check: "Lisbon" already has AA1234/);
  assert.match((await run(eli, 'wander_trip', { trip_id: 'chat-t1' })).text, /flight AA1234 DFW → LIS.*Eli, Nate/);
});

test("Wander's own guard stops what the person couldn't do in the app", { skip }, async () => {
  // An observer is refused at the draft…
  assert.match((await run(person(OBI, 'Obi'), 'wander_add_event', { trip_id: 'chat-t1', date: '2027-03-13', title: 'Tram' })).text, /don't travel/);
  // …and, if a plan got past that, by the database itself.
  const plan = { kind: 'event', trip_id: 'chat-t1', trip_name: 'Lisbon', label: 'Tram', data: { trip_id: 'chat-t1', date: '2027-03-13', title: 'Tram' } };
  await ready;
  await assert.rejects(commitWander(contextFor(person(OBI, 'Obi'), { db: () => actor }), plan, 'forgedkey00000000000'), (e) => e.code === '42501');
  assert.equal((await admin`select count(*)::int as n from wander.docs where id = 'forgedkey00000000000'`)[0].n, 0);
});

test("recipes: the household's library, and nobody else's", { skip }, async () => {
  assert.match((await run(person(NATE, 'Nate'), 'kitchen_find_recipes', { query: 'shrimp' })).text, /Garlic Butter Shrimp/);
  assert.match((await run(person(NATE, 'Nate'), 'kitchen_find_recipes', { tags: ['beef'] })).text, /Beef Chili/);
  assert.match((await run(person(EVE, 'Eve'), 'kitchen_find_recipes', { query: 'shrimp' })).text, /No recipes/);
});

test('a recipe is checked by KitchenHub on draft, then saved once with the draft as its key', { skip }, async () => {
  process.env.HIVE_SIGNING_KEY ||= makeKeys().signingKey;
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, auth: init.headers.authorization, body });
    const recipe = { name: 'Garlic Shrimp', servings: 2, ingredients: [{ text: '1 lb shrimp' }], instructions: ['Cook.'], tags: [] };
    return Response.json(body.dryRun ? { recipe } : { id: `hive_${body.key}`, name: 'Garlic Shrimp', created: true });
  };
  await ready;
  const eli = person(ELI, 'Eli');
  const ctx = (p) => contextFor(p, { db: () => actor, fetchImpl });
  const d = await callAction('kitchen_add_recipe', { markdown: '# Garlic Shrimp\n## Ingredients\n* 1 lb shrimp' }, { person: eli, context: ctx });
  const id = draftId(d.content[0].text);
  assert.ok(id, d.content[0].text);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.dryRun, true);
  assert.match(calls[0].auth, /^Hive /, 'KitchenHub is called as the person, with a pass');
  const c = await callAction('confirm', { draft_id: id }, { person: eli, context: ctx });
  assert.match(c.content[0].text, /Added "Garlic Shrimp"/);
  assert.equal(calls.length, 2);
  assert.match(calls[1].body.key, /^[0-9a-f]{20}$/);
  assert.equal(calls[1].body.dryRun, undefined);
});

test('a trip is created by the person, with a friend on it, once', { skip }, async () => {
  await admin`insert into wander.docs (collection, id, data) values ('friendships', 'chat-f1', ${admin.json({ users: [ELI, EVE], status: 'accepted' })}) on conflict do nothing`;
  const eli = person(ELI, 'Eli');
  // Eve is a friend; Nate travels with Eli already; Zed is nobody.
  assert.match((await run(eli, 'wander_create_trip', { name: 'Austin', destination: 'Austin, TX', travelers: ['Zed'] })).text, /No Wander friend called "Zed"/);
  const d = await run(eli, 'wander_create_trip', { name: 'Austin', destination: 'Austin, TX', start_date: '2026-12-05', end_date: '2026-12-07', travelers: ['Eve', 'Nate'] });
  const id = draftId(d.text);
  assert.ok(id, d.text);
  const c = await run(eli, 'confirm', { draft_id: id });
  const tripKey = /trip id is ([0-9a-f]{20})/.exec(c.text)?.[1];
  assert.ok(tripKey, c.text);
  const members = await admin`select data ->> 'user_id' as u, data ->> 'role' as r from wander.docs where collection = 'trip_members' and data ->> 'trip_id' = ${tripKey} order by id`;
  assert.deepEqual(members.map((m) => [m.u, m.r]), [[ELI, 'owner'], [EVE, 'member'], [NATE, 'member']]);
  assert.match((await run(person(EVE, 'Eve'), 'wander_trips', {})).text, /Austin/);
  assert.match((await run(eli, 'confirm', { draft_id: id })).text, /Created the Wander trip/);
  assert.equal((await admin`select count(*)::int as n from wander.docs where collection = 'trips' and data ->> 'name' = 'Austin' and data ->> 'created_by' = ${ELI}`)[0].n, 1);
  await admin`delete from wander.docs where id = 'chat-f1'`;
});

test('a trip event is changed and a stay removed, each with an undo in History', { skip }, async () => {
  await ready;
  await admin`insert into wander.docs (collection, id, data) values
    ('itinerary_events', 'chat-e1', ${admin.json({ trip_id: 'chat-t1', date: '2027-03-13', title: 'Tram 28', time: '10:00' })}),
    ('trip_accommodations', 'chat-s1', ${admin.json({ trip_id: 'chat-t1', name: 'Memmo', check_in: '2027-03-12', check_out: '2027-03-19', traveler_ids: [ELI] })})
    on conflict do nothing`;
  const eli = person(ELI, 'Eli');
  assert.match((await run(eli, 'wander_trip', { trip_id: 'chat-t1' })).text, /Tram 28 \(activity\) · id chat-e1/);
  const d = await run(eli, 'wander_change', { id: 'chat-e1', changes: { time: '11:30' } });
  assert.match(d.text, /time: 10:00 → 11:30/);
  assert.match((await run(eli, 'confirm', { draft_id: draftId(d.text) })).text, /Changed "Tram 28"/);
  assert.equal((await admin`select data ->> 'time' as t from wander.docs where id = 'chat-e1'`)[0].t, '11:30');
  const r = await run(eli, 'wander_change', { id: 'chat-s1', remove: true });
  assert.match((await run(eli, 'confirm', { draft_id: draftId(r.text) })).text, /Removed the stay "Memmo"/);
  assert.equal((await admin`select count(*)::int as n from wander.docs where id = 'chat-s1'`)[0].n, 0);
  const log = await admin`select data from wander.docs where collection = 'trip_activity' and data ->> 'summary' like '%Memmo%'`;
  assert.equal(log[0].data.undo.ops[0].op, 'set');
  // An observer can't.
  assert.match((await run(person(OBI, 'Obi'), 'wander_change', { id: 'chat-e1', changes: { time: '12:00' } })).text, /don't travel/);
  assert.match((await run(eli, 'wander_trip_summary', { trip_id: 'chat-t1' })).text, /Nights with no stay: 2027-03-12/);
});

test('the meal plan and the pantry, for the household only', { skip }, async () => {
  await ready;
  await admin`insert into kitchen.docs (household_id, path, data) values
    (${HOME}, 'mealPlanEntries/m1', ${admin.json({ date: '2027-01-05', mealType: 'dinner', recipeName: 'Beef Chili', servings: 4, status: 'planned' })}),
    (${HOME}, 'inventory/i1', ${admin.json({ name: 'Whole milk', quantity: 1, unit: 'gal', locationName: 'Fridge', expiresAt: '2027-01-03T00:00:00Z' })})
    on conflict do nothing`;
  const nate = person(NATE, 'Nate');
  assert.match((await run(nate, 'kitchen_meal_plan', { from: '2027-01-01', to: '2027-01-07' })).text, /2027-01-05 Tue dinner: Beef Chili \(serves 4\) · id m1/);
  assert.match((await run(nate, 'kitchen_pantry', { query: 'milk' })).text, /Whole milk, 1 gal \(Fridge\)/);
  assert.match((await run(nate, 'kitchen_pantry', { location: 'freezer' })).text, /inventory is empty|no/);
  assert.match((await run(person(EVE, 'Eve'), 'kitchen_pantry', { query: 'milk' })).text, /has no "milk"/);
  assert.match((await run(person(EVE, 'Eve'), 'kitchen_meal_plan', { from: '2027-01-01', to: '2027-01-07' })).text, /Nothing planned/);
});

test('decisions read as the person; free time together uses both calendars', { skip }, async () => {
  await ready;
  assert.match((await run(person(ELI, 'Eli'), 'decisions', {})).text, /Decided|No decisions|Decision moments/);
  await admin`insert into den.couples (id, data) values ('chat-den', '{}') on conflict do nothing`;
  await admin`insert into den.members (couple_id, user_id) values ('chat-den', ${ELI}), ('chat-den', ${NATE}) on conflict do nothing`;
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(init.headers.authorization);
    const mine = calls.length === 1;
    return Response.json({ events: mine ? [{ start: '2026-12-01T09:00:00-06:00', end: '2026-12-01T17:00:00-06:00', title: 'Work' }] : [{ start: '2026-12-01T18:00:00-06:00', end: '2026-12-01T21:00:00-06:00', title: 'Secret plans' }] });
  };
  process.env.HIVE_SIGNING_KEY ||= makeKeys().signingKey;
  const lookup = async (uid) => ({ uid, email: 'nate@example.com', email_verified: true, name: 'Nate' });
  const out = await callAction('calendar_free_together', { days: 1, minutes: 60 }, {
    person: person(ELI, 'Eli'),
    context: (p) => contextFor(p, { db: () => actor, fetchImpl, lookup, now: () => Date.parse('2026-12-01T06:00:00Z') }),
  });
  const t = out.content[0].text;
  assert.match(t, /you and nate are both free/i);
  assert.match(t, /Tue 1 Dec, 08:00–09:00/);
  assert.match(t, /Tue 1 Dec, 17:00–18:00/);
  assert.match(t, /21:00–22:00/);
  assert.doesNotMatch(t, /Secret plans/);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => /^Hive /.test(c)));
  await admin`delete from den.couples where id = 'chat-den'`;
});

test('a meal is planned, and shopping ticked off, through KitchenHub as the person', { skip }, async () => {
  await ready;
  process.env.HIVE_SIGNING_KEY ||= makeKeys().signingKey;
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path: new URL(url).pathname, method: init.method, body });
    if (url.endsWith('/meals')) return Response.json({ meal: { id: body.dryRun ? null : `hive_${body.key}`, date: body.date, mealType: 'dinner', recipeName: 'Beef Chili', servings: 4, recipeId: 'r2' }, shopping: 1, created: true });
    if (init.method === 'GET') return Response.json({ shopping: [{ id: 'item:a1', name: 'Eggs', qty: '', section: 'Dairy & Eggs', bought: false }, { id: 'meal:beef', name: 'beef', section: 'Meat', why: 'Chili', bought: false }] });
    return Response.json({ ok: true });
  };
  const eli = person(ELI, 'Eli');
  const ctx = (p) => contextFor(p, { db: () => actor, fetchImpl });
  const d = await callAction('kitchen_plan_meal', { date: '2027-01-05', recipe_id: 'r2' }, { person: eli, context: ctx });
  assert.match(d.content[0].text, /Plan in KitchenHub: Beef Chili, dinner on 2027-01-05/);
  assert.match(d.content[0].text, /Check: 2027-01-05 already has Beef Chili for dinner/);
  const c = await callAction('confirm', { draft_id: draftId(d.content[0].text) }, { person: eli, context: ctx });
  assert.match(c.content[0].text, /Planned: Beef Chili/);
  assert.match(calls.at(-1).body.key, /^[0-9a-f]{20}$/);

  assert.match((await callAction('kitchen_tick_shopping', { ids: ['meal:beef'], action: 'remove' }, { person: eli, context: ctx })).content[0].text, /comes from a meal/);
  const t = await callAction('kitchen_tick_shopping', { ids: ['item:a1', 'meal:beef'] }, { person: eli, context: ctx });
  await callAction('confirm', { draft_id: draftId(t.content[0].text) }, { person: eli, context: ctx });
  assert.deepEqual(calls.slice(-2).map((x) => [x.path, x.body]), [['/api/board/shopping/item%3Aa1', { bought: true }], ['/api/board/shopping/meal%3Abeef', { bought: true }]]);
});

test('a receipt is drafted, then put away through KitchenHub once', { skip }, async () => {
  await ready;
  process.env.HIVE_SIGNING_KEY ||= makeKeys().signingKey;
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path: new URL(url).pathname, body });
    const lines = [
      { name: 'whole milk', receipt: 'GV WHL MLK GAL', action: 'top-up', itemId: 'i1', itemName: 'Milk', quantity: 1, unit: 'gallons', location: 'Inside Fridge', price: 3.48, note: '' },
      { name: 'frozen peas', receipt: 'GV PEAS', action: 'new', itemId: null, itemName: null, quantity: 2, unit: 'bags', location: 'Inside Freezer', price: null, note: '' },
      { name: 'sea salt', receipt: 'SEA SALT', action: 'staple', itemId: 'i2', itemName: 'Kosher Salt', quantity: 1, unit: 'boxes', location: 'Spice Cabinet', price: null, note: 'the receipt says 1 oz; counted as 1 boxes' },
    ];
    return Response.json({ lines, shopping: [{ id: 'item:a1', name: 'milk' }], ...(body.dryRun ? {} : { written: 3 }) });
  };
  const eli = person(ELI, 'Eli');
  const ctx = (p) => contextFor(p, { db: () => actor, fetchImpl });
  const d = await callAction('kitchen_add_inventory', {
    store: 'Walmart',
    items: [
      { name: 'whole milk', quantity: 1, unit: 'gallons', price: 3.48, item_id: 'i1', receipt: 'GV WHL MLK GAL' },
      { name: 'frozen peas', quantity: 2, unit: 'bags', receipt: 'GV PEAS' },
      { name: 'sea salt', unit: 'oz', receipt: 'SEA SALT' },
    ],
  }, { person: eli, context: ctx });
  const t = d.content[0].text;
  assert.match(t, /Put away in KitchenHub from Walmart \(3 items\)/);
  assert.match(t, /GV WHL MLK GAL → Milk: \+1 gallons \(Inside Fridge\) · \$3\.48/);
  assert.match(t, /GV PEAS → new: frozen peas, 2 bags, in Inside Freezer/);
  assert.match(t, /Kosher Salt \(always have\)/);
  assert.match(t, /Tick off the shopping list: milk/);
  assert.match(t, /Check: Kosher Salt: the receipt says 1 oz/);
  assert.equal(calls[0].body.dryRun, true);
  assert.equal(calls[0].body.items[0].itemId, 'i1');

  const c = await callAction('confirm', { draft_id: draftId(t) }, { person: eli, context: ctx });
  assert.match(c.content[0].text, /Put away 3 items in KitchenHub: Milk, frozen peas, Kosher Salt\. Ticked off the shopping list: milk/);
  const sent = calls.at(-1).body;
  assert.match(sent.key, /^[0-9a-f]{20}$/);
  assert.deepEqual(sent.shoppingIds, ['item:a1']);
  assert.equal(sent.store, 'Walmart');
  assert.equal(sent.dryRun, undefined);
  // Confirming again saves nothing more.
  const n = calls.length;
  await callAction('confirm', { draft_id: draftId(t) }, { person: eli, context: ctx });
  assert.equal(calls.length, n);
});

test('taking food out is drafted, then done through KitchenHub once', { skip }, async () => {
  await ready;
  process.env.HIVE_SIGNING_KEY ||= makeKeys().signingKey;
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path: new URL(url).pathname, body });
    const lines = [
      { itemId: 'i1', name: 'Squash', unit: 'pieces', action: 'reduce', before: 3, after: 1 },
      { itemId: 'i2', name: 'Celery', unit: '', action: 'delete', before: 1, after: 0 },
    ];
    return Response.json({ lines, ...(body.dryRun ? {} : { changed: 2 }) });
  };
  const eli = person(ELI, 'Eli');
  const ctx = (p) => contextFor(p, { db: () => actor, fetchImpl });
  const d = await callAction('kitchen_remove_inventory', { reason: 'composted', items: [{ item_id: 'i1', take: 2 }, { item_id: 'i2', remove: true }] }, { person: eli, context: ctx });
  const t = d.content[0].text;
  assert.match(t, /Take out of KitchenHub \(composted\)/);
  assert.match(t, /Squash: 3 pieces → 1 pieces/);
  assert.match(t, /Celery: remove all 1/);
  assert.equal(calls[0].path.endsWith('/inventory/remove'), true);
  assert.equal(calls[0].body.dryRun, true);
  const c = await callAction('confirm', { draft_id: draftId(t) }, { person: eli, context: ctx });
  assert.match(c.content[0].text, /Took out of KitchenHub: Squash, Celery\. \(composted\)/);
  assert.match(calls.at(-1).body.key, /^[0-9a-f]{20}$/);
  assert.equal(calls.at(-1).body.dryRun, undefined);
  const n = calls.length;
  await callAction('confirm', { draft_id: draftId(t) }, { person: eli, context: ctx });
  assert.equal(calls.length, n);
});

test('an emailed receipt becomes an inbox draft, listed for approval, approved once, never read twice', { skip }, async () => {
  await ready;
  process.env.HIVE_SIGNING_KEY ||= makeKeys().signingKey;
  const { runFor, pendingDrafts, myWatch, setWatch } = await import('./inbox.mjs');
  const { handle } = await import('../functions/inbox.mjs');
  await admin`delete from brain.inbox_seen where user_id = ${ELI}`;
  await admin`delete from brain.inbox_watch where user_id = ${ELI}`;
  const eli = person(ELI, 'Eli');
  const calls = [];
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path: u.pathname, body });
    if (u.pathname.endsWith('/google/mail')) return Response.json({ messages: [{ id: 'gm1', from: 'Walmart', subject: 'Your pickup is complete', date: '2026-11-30T17:00:00Z', text: 'Whole milk' }] });
    const lines = [{ name: 'whole milk', receipt: 'GV WHL MLK', action: 'new', quantity: 1, unit: 'gallons', location: 'Fridge', price: null, note: '' }];
    return Response.json({ lines, shopping: [], ...(body?.dryRun ? {} : { written: 1 }) });
  };
  const ctx = contextFor(eli, { db: () => actor, fetchImpl });
  const script = [
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'kitchen_add_inventory', input: { store: 'Walmart', items: [{ name: 'whole milk', unit: 'gallons', receipt: 'GV WHL MLK' }] } }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Walmart pickup: 1 grocery to put away' }] },
  ];
  const claude = { beta: { messages: { create: async () => script.shift() } } };
  const sent = [];
  const out = await runFor({ since: new Date().toISOString() }, { person: eli, claude, context: () => ctx, send: async (to, n) => sent.push([to, n]) });
  assert.deepEqual([out.read, out.drafted], [1, 1]);
  assert.equal(sent[0][0].user, ELI);
  assert.match(sent[0][1].message, /Walmart pickup: 1 grocery/);

  const [d] = await admin`select id, source, source_ref, expires_at > now() + interval '6 days' as week from brain.drafts where user_id = ${ELI} and source = 'inbox' order by created_at desc limit 1`;
  assert.deepEqual([d.source, d.source_ref, d.week], ['inbox', 'gm1', true]);
  assert.equal((await admin`select outcome from brain.inbox_seen where user_id = ${ELI} and message_id = 'gm1'`)[0].outcome, 'drafted');
  assert.equal((await pendingDrafts(ctx)).filter((x) => x.id === d.id).length, 1);
  // Others can't see it.
  assert.equal((await pendingDrafts(contextFor(person(NATE, 'Nate'), { db: () => actor, fetchImpl }))).filter((x) => x.id === d.id).length, 0);

  // A second run reads nothing new.
  const again = await runFor({ since: new Date().toISOString() }, { person: eli, claude: { beta: { messages: { create: async () => assert.fail('read twice') } } }, context: () => ctx, send: async () => assert.fail('notified twice') });
  assert.equal(again.read, 0);

  // The page: switch on, list, approve.
  const req = (method, path, body) => new Request(`http://x${path}`, { method, headers: { authorization: 'Bearer t' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const opts = { verify: async () => eli, context: () => ctx };
  await setWatch(ctx, true);
  assert.equal((await myWatch(ctx)).enabled, true);
  const list = await (await handle(req('GET', '/api/inbox'), {}, opts)).json();
  assert.ok(list.drafts.some((x) => x.id === d.id));
  const ok = await handle(req('POST', `/api/inbox/drafts/${d.id}`, { action: 'approve' }), { id: d.id }, opts);
  assert.equal(ok.status, 200);
  assert.match((await ok.json()).message, /Put away 1 item/);
  assert.equal(calls.filter((c) => c.path.endsWith('/inventory') && c.body && !c.body.dryRun).length, 1);
  assert.equal((await handle(req('POST', `/api/inbox/drafts/${d.id}`, { action: 'dismiss' }), { id: d.id }, opts)).status, 404);
  assert.equal((await pendingDrafts(ctx)).filter((x) => x.id === d.id).length, 0);
});

test('an emailed booking with no trip drafts the trip; approving it lets the email be read again', { skip }, async () => {
  await ready;
  const { afterApprove, dismissDraft, pendingDrafts } = await import('./inbox.mjs');
  const eli = person(ELI, 'Eli');
  const ctx = contextFor(eli, { db: () => actor });
  const r = await callAction('wander_create_trip', { name: 'Lisbon', destination: 'Lisbon, Portugal', start_date: '2027-04-01', end_date: '2027-04-08' }, { person: eli, context: () => ctx, from: { source: 'inbox', ref: 'gm2' } });
  const id = draftId(r.content[0].text);
  assert.ok(id, r.content[0].text);
  await ctx.as((tx) => tx`insert into brain.inbox_seen (message_id, outcome, draft_ids) values ('gm2', 'drafted', ${[id]}::uuid[])`);
  const c = await callAction('confirm', { draft_id: id }, { person: eli, context: () => ctx, onCommit: afterApprove });
  assert.match(c.content[0].text, /Created the Wander trip/);
  assert.equal((await admin`select count(*)::int as n from brain.inbox_seen where user_id = ${ELI} and message_id = 'gm2'`)[0].n, 0);
  // Dismissing: a draft that's dismissed can't be confirmed.
  const r2 = await callAction('wander_create_trip', { name: 'Porto', destination: 'Porto' }, { person: eli, context: () => ctx, from: { source: 'inbox', ref: 'gm3' } });
  const id2 = draftId(r2.content[0].text);
  assert.equal(await dismissDraft(ctx, id2), true);
  assert.equal((await pendingDrafts(ctx)).some((x) => x.id === id2), false);
  assert.match((await callAction('confirm', { draft_id: id2 }, { person: eli, context: () => ctx })).content[0].text, /dismissed/);
  await admin`delete from wander.docs where collection = 'trips' and data ->> 'name' in ('Lisbon', 'Porto') and data ->> 'created_by' = ${ELI}`;
});

test('an email that failed (Claude busy) is tried again, three tries in all; one being read is left alone', { skip }, async () => {
  await ready;
  const { runFor } = await import('./inbox.mjs');
  await admin`delete from brain.inbox_seen where user_id = ${ELI}`;
  const eli = person(ELI, 'Eli');
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body || '{}');
    return Response.json({ messages: (body.skip || []).includes('gm9') ? [] : [{ id: 'gm9', from: 'Delta', subject: 'Your flight', date: '2026-11-30T17:00:00Z', text: 'DL 1' }] });
  };
  const ctx = contextFor(eli, { db: () => actor, fetchImpl });
  const busy = { beta: { messages: { create: async () => { throw new Error('529 overloaded'); } } } };
  const opts = { person: eli, claude: busy, context: () => ctx, send: async () => {} };
  const err = console.error; console.error = () => {};
  try {
    for (let i = 1; i <= 3; i += 1) {
      assert.equal((await runFor({ since: new Date().toISOString() }, opts)).read, 1, `try ${i}`);
      const [row] = await admin`select outcome, tries from brain.inbox_seen where user_id = ${ELI} and message_id = 'gm9'`;
      assert.deepEqual([row.outcome, row.tries], ['failed', i]);
    }
    // Three tries: left alone after that.
    assert.equal((await runFor({ since: new Date().toISOString() }, opts)).read, 0);
    // A fresh claim by another run isn't taken over.
    await admin`update brain.inbox_seen set outcome = 'pending', tries = 1 where user_id = ${ELI} and message_id = 'gm9'`;
    const [claimed] = await ctx.as((tx) => tx`insert into brain.inbox_seen (message_id, outcome) values ('gm9', 'pending')
      on conflict (user_id, message_id) do update set tries = brain.inbox_seen.tries + 1
        where brain.inbox_seen.outcome = 'pending' and brain.inbox_seen.seen_at < now() - interval '20 minutes'
      returning message_id`);
    assert.equal(claimed, undefined);
  } finally { console.error = err; }
});
