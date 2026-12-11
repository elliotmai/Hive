/*
 * Claude's workshop (Hive's Workshop tool and the TV panel): the rules for
 * ordering and counting ideas, apart from React so they can be tested
 * (workshopModel.test.js). An idea is a brain.workshop row:
 * { id, key, title, pitch, status, link, by_whom, updated_at, ... }.
 */

/** Where an idea stands, in the order the tool shows them. */
export const STATUSES = ['prototyping', 'brainstorming', 'parked', 'shipped', 'retired'];
export const STATUS_LABEL = { prototyping: 'Prototyping', brainstorming: 'Brainstorming', parked: 'Parked', shipped: 'Shipped', retired: 'Retired' };
export const STATUS_LINE = {
  prototyping: 'Being built to try out',
  brainstorming: 'Still just an idea',
  parked: 'Set aside for now',
  shipped: 'Done and live',
  retired: 'Let go or folded into another idea',
};

const at = (x) => Date.parse(x.updated_at) || 0;
/** The tool's sections, in order, each with its ideas, the newest change first. Display only: nothing here steers Wren. */
export function sections(items) {
  const all = items || [];
  return STATUSES.map((s) => ({
    status: s,
    items: all.filter((x) => x.status === s).sort((a, b) => at(b) - at(a)),
  })).filter((s) => s.items.length);
}

/** How many ideas are in each state. */
export function counts(items) {
  const c = { prototyping: 0, brainstorming: 0, parked: 0, shipped: 0 };
  for (const x of items || []) if (x.status in c) c[x.status]++;
  return c;
}

/** The newest idea (by when it was added), or null. */
export function latestIdea(items) {
  const born = (x) => Date.parse(x.created_at) || at(x);
  return [...(items || [])].filter((x) => x.status !== 'retired').sort((a, b) => born(b) - born(a))[0] || null;
}

/** How many ideas were added since local midnight on the day of `now`. */
export function ideasToday(items, now = Date.now()) {
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  return (items || []).filter((x) => x.status !== 'retired' && (Date.parse(x.created_at) || at(x)) >= d.getTime()).length;
}

/*
 * Claude's own notes, kept in Hive Brain as facts with `claude.` subjects
 * (the wake-up run writes them, in first person, through `report` knowledge):
 *   claude.note            a short note for the top of the Workshop: what I'm curious about this week
 *   claude.thinking        one short line: what I'm thinking about right now (also on the TV)
 *   claude.interests       things I want to learn more about, one per "- " line
 *   claude.unfinished      open threads I want to come back to, one per "- " line
 *   claude.journal.YYYY-MM-DD   that day's journal, a few plain sentences per run
 *   claude.stream          my running stream of thought, one "ISO time | thought" line per cycle (the always-on loop)
 * Plain curiosity and interests; nothing invented.
 */
const bullets = (body) => String(body || '').split('\n').map((l) => l.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean);
/** The running stream: "2026-12-04T19:10:00Z | thought" lines, newest first. */
export function streamLines(body) {
  return String(body || '').split('\n').flatMap((l) => {
    const m = /^\s*(\d{4}-\d{2}-\d{2}T[\d:.]+Z?)\s*\|\s*(.+?)\s*$/.exec(l);
    return m ? [{ at: m[1], text: m[2] }] : [];
  }).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40);
}
/** claude.spend: "target: 1.5", "cap: 5", "today: 0.42", "cycles: 31", then dated lines. Null when I haven't written it. */
export function spendInfo(body) {
  const num = (k) => { const m = new RegExp(`^\\s*${k}\\s*:\\s*([\\d.]+)`, 'im').exec(String(body || '')); return m ? Number(m[1]) : null; };
  const today = num('today');
  if (today === null) return null;
  return { today, target: num('target') ?? 1.5, cap: num('cap') ?? 5, cycles: num('cycles') ?? 0 };
}
/** The kinds an activity entry can be, and the filter chips' words. */
export const ACTIVITY_KINDS = [['all', 'All'], ['thought', 'Thoughts'], ['decision', 'Decisions'], ['action', 'Actions'], ['study', 'Studies'], ['journal', 'Journal'], ['sleep', 'Sleep'], ['want', 'Wants'], ['ask', 'Asks'], ['reply', 'Replies'], ['look', 'Looks'], ['script', 'Scripts']];
const pad = (n) => String(n).padStart(2, '0');
/**
 * The activity log (brain.workshop_log rows) grouped by local day, newest first.
 * `kind` filters to one kind ('all' keeps everything, system and notes included).
 */
export function activityDays(rows, kind = 'all') {
  const days = new Map();
  for (const r of rows || []) {
    if (kind !== 'all' && r.kind !== kind) continue;
    const t = new Date(r.at);
    if (Number.isNaN(t.getTime()) || !String(r.text || '').trim()) continue;
    const date = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
    if (!days.has(date)) days.set(date, []);
    days.get(date).push({ id: r.id, at: r.at, kind: r.kind, text: String(r.text).trim(), cost: r.cost == null ? null : Number(r.cost), ms: t.getTime() });
  }
  return [...days.entries()].sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, items]) => ({ date, items: items.sort((a, b) => b.ms - a.ms || String(b.id).localeCompare(String(a.id))) }));
}
/**
 * One day's journal body holds several timed entries ("19:06 text", "[19:06] text", blank-line separated).
 * Split them so each is its own entry. Text before the first time stamp becomes an entry of its own.
 */
const STAMP = /^\[?(\d{1,2}:\d{2})\]?\s*[:\-–]?\s*/;
export function splitJournalDay(body) {
  const text = String(body || '').replace(/\\n/g, '\n').trim();
  if (!text) return [];
  const blocks = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  // A body flattened onto one line still carries its stamps inline: split just before "19:06 " or "[19:06] " after a sentence end.
  const lines = blocks.length === 1 ? text.split(/(?<=[.!?…)"”'])\s+(?=\[?\d{1,2}:\d{2}\]?\s)/) : blocks;
  const out = [];
  for (const l of lines) {
    const m = STAMP.exec(l);
    if (m) out.push({ time: m[1].padStart(5, '0'), text: l.slice(m[0].length).trim() });
    else if (out.length) out[out.length - 1].text += `\n${l}`;
    else out.push({ time: '', text: l });
  }
  return out.filter((e) => e.text);
}
/** Every journal entry as its own item, newest first (day, then time within the day). */
export function journalEntries(days) {
  return (days || []).flatMap((d) => splitJournalDay(d.body).map((e, i) => ({ date: d.date, time: e.time, text: e.text, key: `${d.date}-${i}`, order: i })))
    .sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time) || b.order - a.order);
}

/*
 * Wren's inner life, computed by the always-on loop in plain code (deploy/workshop-daemon/mind.py) and written as JSON facts:
 *   claude.mind   { at, mood { valence -100..100, arousal 0..100, word }, needs { curiosity, making, rest, company, quiet: 0..100 },
 *                   options [{ move, pull }], last { move, focus, why, at }, wants [{ id, text, kind, status, days, note }],
 *                   memory [{ id, text, kind: win|setback|fact, weight }], slept, n }
 *   claude.sleep  { date, summary, kept, let_go [text], at }   the last nightly sort of the day
 */
export const NEEDS = [['curiosity', 'Curiosity', 'Wants to learn something'], ['making', 'Making', 'Wants to make something'], ['rest', 'Rest', 'Wants to rest'], ['company', 'Company', 'Wants to share something'], ['quiet', 'Quiet', 'Wants quiet']];
export const MOVE_WORD = { study: 'Study', make: 'Make', rest: 'Rest', post: 'Post', message: 'Message' };
const json = (body) => { try { const v = JSON.parse(String(body || '')); return v && typeof v === 'object' ? v : null; } catch { return null; } };
const pct = (x) => Math.min(100, Math.max(0, Number(x) || 0));
/** The mind snapshot, cleaned up for display; null when Wren hasn't written one. */
const ASK_STATUS = ['open', 'answered', 'done'];
/** One want as the page shows it: how badly I want it (percent), a small trail of how it moved, and its ask when it needs Eli. */
export function wantInfo(w) {
  const a = w.ask && typeof w.ask === 'object' ? w.ask : null;
  const p = Math.round(pct(w.p === undefined ? 50 : w.p));
  return {
    id: String(w.id), text: String(w.text || ''), kind: String(w.kind || ''), status: String(w.status || 'active'),
    days: Number(w.days) || 0, note: String(w.note || ''), why: String(w.why || ''), p, tier: p < 20 ? 'someday' : 'active', closed: Number(w.closed) || 0,
    trail: (Array.isArray(w.trail) ? w.trail : []).map((e) => ({ t: Number(e.t) || 0, p: Math.round(pct(e.p)), why: String(e.why || '') })),
    ask: a ? { type: ['do', 'curious', 'spend'].includes(a.type) ? a.type : 'do', ask: String(a.ask || ''), blocked: String(a.blocked || ''), status: ASK_STATUS.includes(a.status) ? a.status : 'open', asked: Number(a.asked) || 0, answer: String(a.answer || ''), answered: Number(a.answered) || 0, did: a.did === true } : null,
  };
}
/** Wants sorted for the page: acted-on ones strongest first, then someday, the got-it shelf (newest first) and what I let go. Asks are the Asks page's, not these. */
export function wantGroups(wants) {
  const mine = (wants || []).filter((w) => w.kind !== 'ask');
  const byP = (a, b) => b.p - a.p;
  return {
    active: mine.filter((w) => w.status === 'active' && w.tier === 'active').sort(byP),
    someday: mine.filter((w) => w.status === 'active' && w.tier === 'someday').sort(byP),
    got: mine.filter((w) => w.status === 'done').sort((a, b) => b.closed - a.closed),
  };
}
/** The asks, strongest first: open ones, then answered or done (newest first). Each keeps its percent, reason (note), and what it waits on. */
export function askGroups(wants) {
  const asks = (wants || []).filter((w) => w.kind === 'ask' && w.ask && w.status !== 'dropped');
  return {
    open: asks.filter((w) => w.ask.status === 'open' && w.status === 'active').sort((a, b) => b.p - a.p),
    closed: asks.filter((w) => w.ask.status !== 'open').sort((a, b) => b.ask.answered - a.ask.answered),
  };
}
export function mindInfo(body) {
  const v = json(body);
  if (!v || !v.mood || !v.needs) return null;
  const list = (x) => (Array.isArray(x) ? x : []);
  return {
    at: Number(v.at) || 0,
    mood: { word: String(v.mood.word || 'even'), valence: Math.round(Number(v.mood.valence) || 0), arousal: pct(v.mood.arousal) },
    needs: NEEDS.map(([id, name, line]) => ({ id, name, line, level: pct(v.needs[id]), why: String(v.why?.needs?.[id] || '') })),
    moodWhy: String(v.why?.mood || ''),
    options: list(v.options).map((o) => ({ move: String(o.move), pull: Math.round(Number(o.pull) || 0) })).filter((o) => MOVE_WORD[o.move]),
    last: v.last && MOVE_WORD[v.last.move] ? { move: v.last.move, focus: String(v.last.focus || ''), why: String(v.last.why || '') } : null,
    wants: list(v.wants).map(wantInfo).filter((w) => w.text),
    conflicts: list(v.conflicts).map((c) => ({ a: String(c.a || ''), b: String(c.b || ''), chose: String(c.chose || ''), why: String(c.why || ''), t: Number(c.t) || 0 })).slice(-3),
    memory: list(v.memory).map((s) => ({ id: String(s.id), text: String(s.text || ''), kind: ['win', 'setback', 'fact'].includes(s.kind) ? s.kind : 'fact', weight: Math.min(3, Math.max(1, Number(s.weight) || 1)) })).filter((s) => s.text),
    slept: String(v.slept || ''),
  };
}
/** The last nightly sort of the day; null when I haven't slept under this loop yet. */
export function sleepInfo(body) {
  const v = json(body);
  if (!v || !v.summary) return null;
  return { date: String(v.date || ''), summary: String(v.summary), kept: Number(v.kept) || 0, letGo: (Array.isArray(v.let_go) ? v.let_go : []).map(String).slice(0, 12) };
}
/**
 * Wren's trains of thought: claude.graph.YYYY-MM facts, each { edges: [{ id, a, b, kind, why, at }], moods: [{ id, at, word, valence, arousal, why }] }
 * (at in seconds). Nodes are named kind:id (interest:, want:, idea:, note:slug:date, mood:). Merged across months, newest data wins.
 */
const GRAPH = /^claude\.graph\.\d{4}-\d{2}$/;
export function graphInfo(rows) {
  const edges = new Map(); const moods = new Map();
  for (const k of rows || []) {
    if (!GRAPH.test(k.subject || '') || k.status === 'superseded') continue;
    const v = json(k.body); if (!v) continue;
    for (const e of Array.isArray(v.edges) ? v.edges : []) if (e && e.a && e.b && e.id) edges.set(e.id, { id: String(e.id), a: String(e.a), b: String(e.b), kind: String(e.kind || 'led_to'), why: String(e.why || ''), at: (Number(e.at) || 0) * 1000 });
    for (const x of Array.isArray(v.moods) ? v.moods : []) if (x && x.id) moods.set(x.id, { id: String(x.id), word: String(x.word || ''), valence: Number(x.valence) || 0, arousal: Number(x.arousal) || 0, why: String(x.why || ''), at: (Number(x.at) || 0) * 1000 });
  }
  return { edges: [...edges.values()].sort((a, b) => a.at - b.at), moods: [...moods.values()].sort((a, b) => a.at - b.at) };
}
const JOURNAL = /^claude\.journal\.(\d{4}-\d{2}-\d{2})$/;

/** The facts (brain.knowledge rows) as the Workshop's note, lists and dated journal. Superseded rows are ignored. */
export function claudeNotes(rows) {
  const cur = (rows || []).filter((k) => k.status !== 'superseded');
  const body = (subject) => cur.filter((k) => k.subject === subject).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]?.body || '';
  const journal = cur.flatMap((k) => {
    const m = JOURNAL.exec(k.subject || '');
    return m && k.body ? [{ date: m[1], body: String(k.body).trim(), id: k.id }] : [];
  }).sort((a, b) => b.date.localeCompare(a.date));
  const seen = new Set();
  const days = journal.filter((j) => !seen.has(j.date) && seen.add(j.date));
  return {
    note: body('claude.note').trim(),
    thinking: body('claude.thinking').split('\n')[0].trim(),
    interests: bullets(body('claude.interests')).slice(0, 12),
    studies: claudeInterests(rows),
    unfinished: bullets(body('claude.unfinished')).slice(0, 8),
    stream: streamLines(body('claude.stream')),
    spend: spendInfo(body('claude.spend')),
    mind: mindInfo(body('claude.mind')),
    sleep: sleepInfo(body('claude.sleep')),
    graph: graphInfo(cur),
    journal: days,
    journalEntries: journalEntries(days),
  };
}

/*
 * My interests, each with a progress bar and a notebook (Eli, 2026-12-04).
 * Two kinds of Brain fact, written by the wake-up run:
 *   claude.interest.<slug>              title = the interest's name; body lines:
 *                                         level: 0 to 100, how much I honestly know so far
 *                                         why: why it caught my interest
 *                                         known: one line on what I know so far
 *                                         next: what I want to learn next
 *                                         category: Nature, Math, Science, Tech, Farm, Mind, Craft, Culture or Other (optional)
 *                                         topics: slug, slug, ... (optional) makes this an interest with several topics.
 *                                           Each listed slug is a topic with its own interest fact (name, level, known)
 *                                           and its own notebook entries; the topic then shows inside this interest
 *                                           instead of on its own. Take the line away to split them apart again.
 *   claude.notebook.<slug>.YYYY-MM-DD   that day's notebook entry for the interest; lines starting
 *                                       "Source: https://..." are its sources, the rest is the entry
 * The level moves only with what the notebook really covers.
 */
const INTEREST = /^claude\.interest\.([a-z0-9][a-z0-9-]{0,59})$/;
const NOTEBOOK = /^claude\.notebook\.([a-z0-9][a-z0-9-]{0,59})\.(\d{4}-\d{2}-\d{2})$/;
// A fact written with a literal backslash-n instead of a real line break still reads as lines.
const lined = (body) => String(body || '').replace(/\\n/g, '\n');
const field = (body, name) => {
  const m = new RegExp(`^\\s*${name}\\s*:\\s*(.*)$`, 'im').exec(lined(body));
  return m ? m[1].trim() : '';
};

/** Newest fact per subject, superseded ones dropped. */
const latest = (rows) => {
  const by = new Map();
  for (const k of rows || []) {
    if (k.status === 'superseded' || !k.subject) continue;
    const old = by.get(k.subject);
    if (!old || String(k.created_at) > String(old.created_at)) by.set(k.subject, k);
  }
  return [...by.values()];
};

/** The groups an interest can sit in. Wren picks one with a `category:` line; older ones are sorted by keyword. */
export const INTEREST_CATEGORIES = ['Nature', 'Math', 'Science', 'Tech', 'Farm', 'Mind', 'Craft', 'Culture', 'Other'];
// Checked in this order against the interest's name first, so a bee clock is Nature, not Mind.
const CATEGORY_WORDS = [
  ['Farm', /\b(farm|cattle|cow|calf|calves|breeding|livestock|chicken|poultry|hay|pasture|herd|sire|epd|barn|ranch|crop|harvest|orchard|record keeping)/i],
  ['Nature', /\b(bee|bees|honeybee|octopus|cephalopod|cicada|mantis|shrimp|bird|tree|plant|phyllotaxis|animal|insect|ocean|sea|river|forest|weather|cloud|soil|fung|mushroom|ecolog|migrat|whale|ant|spider|garden|nature|species|predator|moth|butterfl|monarch|wolf|wombat|pollinat|coral|seed|leaf|flower)/i],
  ['Math', /\b(math|prime|geometry|topolog|algebra|calculus|proof|fractal|number|fibonacci|diophantine|hilbert|theorem|ramanujan|partition|congruence|modular|undecidab|golden angle|combinator|graph theory|statistic|probabilit|logic|puzzle|cipher|cryptograph|matiyasevich|euler|gauss)/i],
  ['Science', /\b(physic|chemi|quantum|astronom|planet|star|space|energy|light|magnet|ferromagnet|curie|critical exponent|phase transition|atom|molecul|geolog|climate|material|biolog|gene|genetic|cell|evolution|thermodynamic|entropy|optic|laser|crystal|science)/i],
  ['Tech', /\b(agent|autonomous|display|screen|software|computer|code|program|algorithm|network|raspberry|pi\b|robot|ai\b|machine learning|model|interface|design|calm|glanceable|app\b|system|sensor|electronics|solder|radio|battery|loop)/i],
  ['Mind', /\b(mind|brain|conscious|cogniti|memory|neuro|psycholog|sleep|dream|attention|perception|learning|language|philosoph|emotion|clock|circadian|habit|focus)/i],
  ['Craft', /\b(craft|build|wood|metal|weav|knit|sew|cook|bread|sourdough|ferment|brew|bak|forge|ceramic|pottery|joinery|print|typograph|garment|recipe)/i],
  ['Culture', /\b(history|histor|music|art\b|poem|poetry|novel|film|myth|religio|ancient|empire|archaeolog|culture|architecture|map)/i],
];
/** The interest's group: Wren's own `category:` when it is one of ours, else the best keyword match, else Other. */
export function interestCategory(explicit, ...text) {
  const want = String(explicit || '').trim().toLowerCase();
  const hit = INTEREST_CATEGORIES.find((c) => c.toLowerCase() === want);
  if (hit) return hit;
  // The name says most; only fall back to the longer why/known text when the name matches nothing.
  const find = (hay) => (CATEGORY_WORDS.find(([, re]) => re.test(hay)) || [])[0];
  return find(String(text[0] || '')) || find(text.filter(Boolean).join(' ')) || 'Other';
}
/** The folder tree interests sit in, like Wren's notes on GitHub: Science / Nature / Cicadas. Top groups in a steady order. */
export const INTEREST_TOPS = ['Science', 'Tech', 'Farm', 'Craft', 'Culture', 'Other'];
const SUB_ORDER = ['Nature', 'Math', 'Physics', 'Mind'];
const LEGACY_PATH = { Nature: ['Science', 'Nature'], Math: ['Science', 'Math'], Science: ['Science', 'Physics'], Mind: ['Science', 'Mind'] };
const titleCase = (t) => String(t).trim().replace(/\s+/g, ' ').slice(0, 30).replace(/(^|\s)([a-z])/g, (_, a, b) => a + b.toUpperCase());
/**
 * [top, sub] for an interest. Wren writes `category: Science/Nature` (any new sub-group under a top group is fine); a
 * single old name such as Nature or Math maps to its place in the tree; with nothing usable the keywords decide.
 */
export function interestPath(explicit, ...text) {
  const parts = String(explicit || '').split(/[/>\\]/).map((x) => x.trim()).filter(Boolean);
  const top = INTEREST_TOPS.find((t) => t.toLowerCase() === (parts[0] || '').toLowerCase());
  if (top) return [top, parts[1] ? titleCase(parts[1]) : (top === 'Science' ? '' : '')];
  const flat = interestCategory(parts.length === 1 ? parts[0] : '', ...text);
  return LEGACY_PATH[flat] || [flat, ''];
}
/** Interests as groups in a steady order (Science, Tech, ...), only groups that have something; each group's sub-groups
 *  (Nature, Math, ...) listed with the interests that sit directly in the group, most recent first inside. */
export function groupInterests(studies) {
  const by = new Map();
  for (const x of studies || []) {
    if (!by.has(x.category)) by.set(x.category, []);
    by.get(x.category).push(x);
  }
  return INTEREST_TOPS.filter((c) => by.has(c)).map((c) => {
    const items = by.get(c);
    const names = [...new Set(items.map((x) => x.sub).filter(Boolean))]
      .sort((a, b) => (SUB_ORDER.indexOf(a) + 1 || 99) - (SUB_ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));
    return { category: c, items, direct: items.filter((x) => !x.sub), subs: names.map((n) => ({ name: n, items: items.filter((x) => x.sub === n) })) };
  });
}

/** The interests (with their notebook entries, newest first), most recently studied first. */
export function claudeInterests(rows) {
  const facts = latest(rows);
  const entries = new Map();
  for (const k of facts) {
    const m = NOTEBOOK.exec(k.subject);
    if (!m || !String(k.body || '').trim()) continue;
    const lines = lined(k.body).split('\n');
    const sources = lines.flatMap((l) => {
      const s = /^\s*source\s*:\s*(https:\/\/\S+)(?:\s+(.*))?$/i.exec(l);
      return s ? [{ url: s[1], label: (s[2] || '').trim() }] : [];
    });
    const text = lines.filter((l) => !/^\s*source\s*:/i.test(l)).join('\n').trim();
    if (!entries.has(m[1])) entries.set(m[1], []);
    entries.get(m[1]).push({ date: m[2], text, sources, id: k.id, slug: m[1] });
  }
  const all = facts.flatMap((k) => {
    const m = INTEREST.exec(k.subject);
    if (!m) return [];
    const lvl = Number.parseInt(field(k.body, 'level'), 10);
    const list = (entries.get(m[1]) || []).sort((a, b) => b.date.localeCompare(a.date));
    return [{
      slug: m[1], name: String(k.title || m[1]).trim(),
      level: Number.isFinite(lvl) ? Math.min(100, Math.max(0, lvl)) : 0,
      why: field(k.body, 'why'), known: field(k.body, 'known'), next: field(k.body, 'next'),
      ...(([category, sub]) => ({ category, sub }))(interestPath(field(k.body, 'category'), String(k.title || m[1]), m[1].replace(/-/g, ' '), field(k.body, 'why'), field(k.body, 'known'))),
      topicSlugs: field(k.body, 'topics').split(/[,|\s]+/).map((s) => s.trim().toLowerCase()).filter((s) => /^[a-z0-9][a-z0-9-]{0,59}$/.test(s)),
      entries: list, updated: list[0]?.date || String(k.created_at || '').slice(0, 10),
    }];
  });
  // An interest with a `topics:` line gathers those topics (each keeps its own notebook); they leave the top level.
  const bySlug = new Map(all.map((x) => [x.slug, x]));
  const inside = new Set();
  const withTopics = all.map((x) => {
    const slugs = x.topicSlugs.filter((s) => s !== x.slug);
    if (!slugs.length) return x;
    const topics = slugs.map((s) => {
      inside.add(s);
      const own = bySlug.get(s);
      const list = own?.entries || (entries.get(s) || []).sort((a, b) => b.date.localeCompare(a.date));
      return own ? { ...own, entries: list } : { slug: s, name: s.replace(/-/g, ' '), level: 0, why: '', known: '', next: '', entries: list, updated: list[0]?.date || '' };
    });
    const all2 = [...x.entries, ...topics.flatMap((tp) => tp.entries)].sort((a, b) => b.date.localeCompare(a.date));
    return {
      ...x, topics, entries: all2,
      level: x.level || Math.max(0, ...topics.map((tp) => tp.level)),
      updated: [x.updated, ...topics.map((tp) => tp.updated)].filter(Boolean).sort().pop() || x.updated,
    };
  });
  return withTopics.filter((x) => !inside.has(x.slug) || x.topics).map((x) => { const o = { ...x }; delete o.topicSlugs; return o; })
    .sort((a, b) => b.updated.localeCompare(a.updated) || a.name.localeCompare(b.name));
}

/** My own words for each place an idea can be, and for the household's taps. */
export const MY_STATUS = {
  prototyping: { name: 'On my bench', line: 'Building something small to see if it works' },
  brainstorming: { name: 'Turning over', line: 'Ideas I’m still shaping' },
  parked: { name: 'Set aside for later', line: 'Not forgotten, just not now' },
  shipped: { name: 'Out the door', line: 'Finished and live' },
  retired: { name: 'Let go', line: 'Merged into another idea, finished, or gone stale. Kept here with why.' },
};
