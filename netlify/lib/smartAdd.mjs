/*
 * Smart add: Claude (Haiku) reads what someone typed into the Tasks or Notes
 * add box and returns the items it means, as data: one or more tasks with due
 * days, or one or more notes. The page shows them as a preview before
 * anything is saved, and falls back to its own rules (src/hive/tasksModel.js,
 * notesModel.js) when this is unavailable.
 *
 * Environment: ANTHROPIC_API_KEY.
 */
import Anthropic from '@anthropic-ai/sdk';

export const SMART_MODEL = 'claude-haiku-5-5';
const TIMEOUT_MS = 8000;
const MAX_ITEMS = 30;

const COMMON = `You turn one typed line or block into items for a household app. Return them with the tool. Keep the person's own words for names; fix only obvious capitalization. Never invent items the text does not contain. American spelling.`;

const SYSTEM = {
  tasks: `${COMMON}
Each item is one to-do. A list like "today: Walmart, gas, CVS" makes one task per item, each with that day. "Friday: mow, clean house" gives both Friday. An item that names its own day keeps it. A weekday name means the next such day, counting today. "next week" means the coming Monday. No day given means due is null. Put any time ("at 3pm") at the end of the task title, there is no time field. A title is short and starts with a verb or noun, with no day words in it.`,
  notes: `${COMMON}
Each item is one note. "gate code: 4417 #farm" is title "gate code", body "4417", label "farm". "list groceries: milk, eggs" is a checklist: the body has one line per item, each "- [ ] item". A short line with nothing more is just a title. Longer thoughts go in the body, with a short title if one is obvious. #word is a label (lowercase, one word). "pin" or "!pin" pins it. "household" or "@household" shares it. Several notes are made only when the text clearly separates them.`,
};

const TOOL = {
  tasks: {
    name: 'add_tasks',
    description: 'The tasks to add.',
    input_schema: {
      type: 'object',
      properties: { items: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, due: { type: ['string', 'null'], description: 'YYYY-MM-DD or null' } }, required: ['title', 'due'] } } },
      required: ['items'],
    },
  },
  notes: {
    name: 'add_notes',
    description: 'The notes to add.',
    input_schema: {
      type: 'object',
      properties: { items: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' }, labels: { type: 'array', items: { type: 'string' } }, pinned: { type: 'boolean' }, shared: { type: 'boolean' } }, required: ['title', 'body', 'labels', 'pinned', 'shared'] } } },
      required: ['items'],
    },
  },
};

const day = (v) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
};
const str = (v, n) => (typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, n) : '');

/** What Claude returned, cleaned: only well-formed items, capped. */
export function tidyItems(kind, raw) {
  const list = Array.isArray(raw?.items) ? raw.items.slice(0, MAX_ITEMS) : [];
  if (kind === 'tasks') {
    const seen = new Set();
    return list.map((x) => ({ title: str(x?.title, 500).replace(/\s+/g, ' '), due: day(x?.due) }))
      .filter((x) => { const k = `${x.title.toLowerCase()}|${x.due}`; if (!x.title || seen.has(k)) return false; seen.add(k); return true; });
  }
  return list.map((x) => ({
    title: str(x?.title, 200).replace(/\s+/g, ' '),
    body: str(x?.body, 20000),
    labels: [...new Set((Array.isArray(x?.labels) ? x.labels : []).map((l) => str(l, 30).replace(/^#/, '').toLowerCase()).filter(Boolean))].slice(0, 8),
    pinned: x?.pinned === true,
    shared: x?.shared === true,
  })).filter((x) => x.title || x.body);
}

let shared;
const client = () => (shared ??= new Anthropic({ timeout: TIMEOUT_MS, maxRetries: 0 }));

export class SmartUnavailable extends Error {}

/**
 * Items for `text`. `today` is the person's own date (YYYY-MM-DD), because
 * "Friday" depends on where they are. Throws SmartUnavailable when Claude
 * can't be reached, so the page uses its own rules.
 */
export async function smartItems(kind, text, today, { claude, model = SMART_MODEL } = {}) {
  if (!TOOL[kind]) throw new SmartUnavailable('Unknown kind');
  if (!claude && !process.env.ANTHROPIC_API_KEY) throw new SmartUnavailable('No key');
  const d = day(today);
  if (!d) throw new SmartUnavailable('Bad date');
  const weekday = new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  try {
    const r = await (claude || client()).messages.create({
      model,
      max_tokens: 2000,
      system: `${SYSTEM[kind]}\nToday is ${weekday}, ${d}.`,
      tools: [TOOL[kind]],
      tool_choice: { type: 'tool', name: TOOL[kind].name },
      messages: [{ role: 'user', content: String(text).slice(0, 3000) }],
    });
    const use = (r.content || []).find((b) => b.type === 'tool_use');
    if (!use) throw new SmartUnavailable('No answer');
    const items = tidyItems(kind, use.input);
    if (!items.length) throw new SmartUnavailable('Nothing found');
    return items;
  } catch (e) {
    throw e instanceof SmartUnavailable ? e : new SmartUnavailable(e.message);
  }
}
