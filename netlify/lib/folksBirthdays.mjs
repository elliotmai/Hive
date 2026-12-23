/*
 * Birthdays from your calendars into Folks, one way (netlify/functions/folks-sync.mjs,
 * the daily folks-run, and the "Sync birthdays" button in src/hive/Folks.jsx).
 *
 * Reads the calendars of every linked Google account that has its calendar
 * switched on. A calendar counts as a birthday source when it is Google's own
 * Birthdays calendar, has "birthday" in its name, or is the one called "NH";
 * every all-day event on those is a person's birthday. On any other calendar
 * only events that say "birthday" in the title count ("Sam's birthday").
 *
 * Then, matching by name so a re-sync never doubles anyone:
 *   - someone with that name already in Folks keeps their own details; they
 *     only get a birthday if they have none yet (an edit you made always wins)
 *   - someone new is added, with the birthday
 * Nothing is ever deleted and no notes or gifts are touched.
 */
import { eventsOf, calendarsOf } from './googleCalendar.mjs';
import { tokenFor } from './googleAccounts.mjs';
import { create } from './hiveFolks.mjs';

const BIRTHDAYS_ID = /addressbook#contacts@group\.v\.calendar\.google\.com$/i;
const SOURCE_NAME = /birthday|b-?day|^\s*nh\s*$|\bnh\b/i;
const NOT_A_PERSON = /\b(party|dinner|lunch|brunch|planning|plan|gift|present|shopping|reminder|cake|card|call)\b/i;
const WORD = /\b(birthday|b-?day)s?\b/i;

/** True when everything on this calendar is a birthday. */
export const isSourceCalendar = (c) => BIRTHDAYS_ID.test(c.id) || SOURCE_NAME.test(c.name || '');

const stripEmoji = (s) => s.replace(/[\p{Extended_Pictographic}‍️]/gu, ' ');

/** The person's name in an event title, or '' when it isn't one. `source` = on a birthday calendar. */
export function nameFromTitle(title, { source = false } = {}) {
  let t = stripEmoji(String(title || '')).replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const has = WORD.test(t);
  if (!source && NOT_A_PERSON.test(t)) return '';
  if (!has && !source) return '';
  t = t
    .replace(/^\s*(happy\s+)?(birthday|b-?day)\s*[:\-–—]\s*/i, '')
    .replace(/[’']s\s+(\d+(st|nd|rd|th)\s+)?(birthday|b-?day)s?\b.*$/i, '')
    .replace(/\s+(\d+(st|nd|rd|th)\s+)?(birthday|b-?day)s?\b.*$/i, '')
    .replace(/\s*\(.*?\)\s*/g, ' ')
    .replace(/^(happy\s+)?(birthday|b-?day)\s+(to\s+)?/i, '')
    .replace(/[’']s$/i, '')
    .replace(/\s+/g, ' ').trim();
  if (!t || t.length > 120 || WORD.test(t)) return '';
  return t;
}

const fold = (s) => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Birthdays from raw all-day events: [{ name, month, day }], one per person and day. */
export function birthdaysFrom(events, { source }) {
  const out = new Map();
  for (const e of events) {
    if (!e.allDay) continue;
    const name = nameFromTitle(e.title, { source });
    const m = /^\d{4}-(\d{2})-(\d{2})/.exec(e.start || '');
    if (!name || !m) continue;
    const month = Number(m[1]), day = Number(m[2]);
    const key = `${fold(name)}|${month}|${day}`;
    if (!out.has(key)) out.set(key, { name, month, day });
  }
  return [...out.values()];
}

/**
 * What to do: for each birthday, which person it belongs to (by name) and
 * whether that person needs the date added. Pure; `people`/`dates` as Folks loads them.
 */
export function plan(found, people, dates) {
  const byName = new Map();
  const byFirst = new Map();
  for (const p of people) {
    const k = fold(p.name);
    if (!byName.has(k)) byName.set(k, p);
    const first = k.split(' ')[0];
    byFirst.set(first, [...(byFirst.get(first) || []), p]);
  }
  const hasBirthday = new Set(dates.filter((d) => d.kind === 'birthday').map((d) => d.person_id));
  const steps = [];
  const queued = new Set();
  for (const b of found) {
    const k = fold(b.name);
    let p = byName.get(k);
    // "Sam" on the calendar and "Sam Lee" in Folks (or the reverse) is the same person when only one Sam is kept.
    if (!p && !k.includes(' ')) { const same = byFirst.get(k) || []; if (same.length === 1) p = same[0]; }
    if (!p && k.includes(' ')) { const same = (byFirst.get(k.split(' ')[0]) || []).filter((x) => !fold(x.name).includes(' ')); if (same.length === 1) p = same[0]; }
    if (p) {
      if (hasBirthday.has(p.id) || queued.has(p.id)) steps.push({ do: 'skip', person: p, ...b });
      else { queued.add(p.id); steps.push({ do: 'date', person: p, ...b }); }
    } else if (!queued.has(`new:${k}`)) {
      queued.add(`new:${k}`);
      steps.push({ do: 'person', ...b });
    }
  }
  return steps;
}

/** Look: every birthday on this person's calendars. Returns { found, sources, problems }. */
export async function readBirthdays(ctx, { today, f = fetch, den } = {}) {
  const accounts = await ctx.as((tx) => tx`select id, email from google.accounts where status = 'ok' and calendar_on order by created_at`);
  const from = today;
  const end = new Date(`${today}T00:00:00Z`); end.setUTCDate(end.getUTCDate() + 366);
  const to = end.toISOString().slice(0, 10);
  const found = [], sources = [], problems = [];
  await Promise.all(accounts.map(async (a) => {
    try {
      const token = await tokenFor(ctx, a.id, { f, den });
      const cals = await calendarsOf(token, { f });
      await Promise.all(cals.map(async (c) => {
        const source = isSourceCalendar(c);
        const events = await eventsOf(token, c.id, { from, to }, { f });
        const list = birthdaysFrom(events, { source });
        if (source) sources.push(c.name);
        found.push(...list);
      }));
    } catch (e) {
      problems.push(e.status === 409 ? 'Link your Google account again in Settings.' : 'Google didn’t answer.');
    }
  }));
  return { found, sources: [...new Set(sources)], problems: [...new Set(problems)], accounts: accounts.length };
}

/** Add what's missing to Folks from found birthdays. Returns counts and the names touched. */
export async function applyBirthdays(ctx, found, { load }) {
  const { people, dates } = await load(ctx);
  const out = { addedPeople: [], addedDates: [], unchanged: 0, found: found.length };
  for (const s of plan(found, people, dates)) {
    if (s.do === 'skip') { out.unchanged += 1; continue; }
    let id = s.person?.id;
    if (s.do === 'person') {
      id = (await create(ctx, { what: 'person', name: s.name })).id;
      out.addedPeople.push(s.name);
    } else out.addedDates.push(s.person.name);
    await create(ctx, { what: 'date', person_id: id, kind: 'birthday', month: s.month, day: s.day });
  }
  return out;
}

/** Read the calendars, then add what's missing to Folks. */
export async function syncBirthdays(ctx, { load, today, f = fetch, den } = {}) {
  const read = await readBirthdays(ctx, { today, f, den });
  const out = await applyBirthdays(ctx, read.found, { load });
  return { ...out, sources: read.sources, problems: read.problems, accounts: read.accounts };
}

/** Birthdays in a .vcf file (an iPhone or iCloud contacts export): [{ name, month, day }]. */
export function birthdaysFromVcf(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const out = new Map();
  let card = null;
  const done = () => {
    if (!card?.name || !card.bday) return;
    const m = /^(?:\d{4}-?|--)(\d{2})-?(\d{2})/.exec(card.bday.trim());
    if (!m) return;
    const month = Number(m[1]), day = Number(m[2]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return;
    out.set(`${fold(card.name)}|${month}|${day}`, { name: card.name, month, day });
  };
  for (const line of lines) {
    const [head, ...rest] = line.split(':');
    const key = head.replace(/^[\w-]+\./, '').split(';')[0].toUpperCase();
    const val = rest.join(':').trim();
    if (key === 'BEGIN' && val.toUpperCase() === 'VCARD') card = {};
    else if (key === 'END' && val.toUpperCase() === 'VCARD') { done(); card = null; }
    else if (!card) continue;
    else if (key === 'FN' && val) card.name = val.replace(/\\,/g, ',').slice(0, 120);
    else if (key === 'N' && !card.name) { const [last, first] = val.split(';'); card.name = [first, last].filter(Boolean).join(' ').trim(); }
    else if (key === 'BDAY') card.bday = val;
  }
  return [...out.values()];
}
