/*
 * Task boards in the Hive Brain connector: every app has one, and a Claude
 * that works on the app takes its work from it. The rules (one agent per task,
 * tested before it reaches the person, approved before it goes live) are in
 * the database, in brain.key_board_do; this file only words the tools and
 * their answers. A page (the app canvas) asks for format "json".
 */

const COLS = [['for_you', 'For you'], ['testing', 'Testing'], ['doing', 'Doing'], ['todo', 'To do'], ['backlog', 'Backlog'], ['live', 'Went live lately']];
const REF = { type: 'string', pattern: '^[A-Za-z]{2,5}-[0-9]{1,9}$', description: "The task's number, like GF-12." };
const BOARD = { type: 'string', maxLength: 120, description: "The app's board, like galaxyfarm, or its repo as owner/name." };
const AGENT = { type: 'string', maxLength: 60, description: "Who you are on the board. Use your thread's or session's title, the same one every time." };
const WORDS = { type: 'string', maxLength: 300, description: "The person's own words, copied from their message. They are kept in the task's history, where the person sees them. Never write them yourself." };
const FORMAT = { type: 'string', enum: ['text', 'json'], default: 'text', description: 'json is for pages.' };
const hints = (title, more) => ({ title, readOnlyHint: false, destructiveHint: false, openWorldHint: false, ...more });
const KIND = { type: 'string', enum: ['new', 'fix', 'care'], description: 'new (something new), fix (something broken) or care (upkeep). A new task is new unless you say.' };

export const BOARD_TOOLS = [
  {
    name: 'board_list',
    title: 'Task boards',
    description: "The apps' task boards: what waits for the person, what is being tested, who is on what, what is claimed but not started (to do), and the backlog nobody has claimed (top first). Read an app's board before working on that app. Name one board to also see each task's history. Read-only.",
    inputSchema: { type: 'object', properties: { board: BOARD, format: FORMAT } },
    annotations: { title: 'Task boards', readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'board_add',
    title: 'Add a task',
    description: "Put a task on an app's board. It waits in the backlog until an agent claims it. When the person asked for it to be done now, set start and give their words, and it goes to the top. Something you noticed yourself waits its turn. Adding an open task's title again changes nothing.",
    inputSchema: { type: 'object', required: ['board', 'title'], properties: {
      board: BOARD, title: { type: 'string', maxLength: 160, description: 'What should be different when it is done, in plain words.' },
      details: { type: 'string', maxLength: 4000 }, kind: KIND, by: { type: 'string', maxLength: 60, description: "Who thought of it: your agent name, or leave out when the person did." },
      start: { type: 'boolean', default: false }, words: WORDS, format: FORMAT } },
    annotations: hints('Add a task', { idempotentHint: true }),
  },
  {
    name: 'board_take',
    title: 'Claim a task',
    description: "Claim a task before you work on it. It moves from the backlog to to do with your name on it. With a board you get the top of the backlog; with a ref, that task. Then board_move start when you begin. Name another task to line it up; three at most. It is refused when another agent has it or the board is paused: pick other work then, and never do the work anyway.",
    inputSchema: { type: 'object', required: ['agent'], properties: { board: BOARD, ref: REF, agent: AGENT, agent_link: { type: 'string', maxLength: 400, description: "Your thread's or session's https address." }, note: { type: 'string', maxLength: 300 }, format: FORMAT } },
    annotations: hints('Claim a task', { idempotentHint: true }),
  },
  {
    name: 'board_move',
    title: 'Move your task along',
    description: "Say where the task you hold is. start: you are beginning a task you claimed; one at a time. note: what you are doing this minute. test: it is built and you are trying it out. fix: the test found something (note says what), back to doing. ready: tested, now for the person; checked says what you tried and how it went, on phone, tablet and laptop for anything with a screen. release: you are setting it down, so it returns to the backlog (note says why). live: it was approved and is now deployed. Nothing goes from doing to the person without testing, and nothing goes live without the person's approval.",
    inputSchema: { type: 'object', required: ['ref', 'agent', 'step'], properties: {
      ref: REF, agent: AGENT, step: { type: 'string', enum: ['start', 'note', 'test', 'fix', 'ready', 'release', 'live'] }, note: { type: 'string', maxLength: 300 },
      checked: { type: 'string', maxLength: 1000 }, link: { type: 'string', maxLength: 400, description: 'Where to see it: a pull request, a page or a deploy (https).' }, format: FORMAT } },
    annotations: hints('Move your task along'),
  },
  {
    name: 'board_answer',
    title: "The person's say on a task",
    description: "Only for what the person said or did themselves. approve: they said yes to a task that waits for them. put_back: they said no, so it returns to the backlog. place: they want it before another task in the backlog, or taken out of an agent's hands (col backlog). A task only reaches to do when an agent claims it. comment: they said something about it. edit: they changed its wording. delete: they do not want it. Needs their own words. An agent never answers for the person, not even when the work is clearly good.",
    inputSchema: { type: 'object', required: ['ref', 'step', 'words'], properties: {
      ref: REF, step: { type: 'string', enum: ['approve', 'put_back', 'place', 'comment', 'edit', 'delete'] }, words: WORDS,
      col: { type: 'string', enum: ['backlog'], description: 'For place.' }, before: { ...REF, description: 'For place: the task it should sit above. Left out, it goes last.' },
      title: { type: 'string', maxLength: 160 }, details: { type: 'string', maxLength: 4000 }, kind: KIND, format: FORMAT } },
    annotations: hints("The person's say on a task", { destructiveHint: true }),
  },
  {
    name: 'board_set',
    title: 'Set up a board',
    description: "Make an app's board, or rename or pause it. A paused board hands out no work. Pause or start one only when the person asks.",
    inputSchema: { type: 'object', required: ['board'], properties: { board: { ...BOARD, maxLength: 40, pattern: '^[a-z0-9][a-z0-9-]{0,39}$' }, name: { type: 'string', maxLength: 60 },
      prefix: { type: 'string', pattern: '^[A-Za-z]{2,5}$', description: 'What its task numbers start with, like GF. Set once.' }, repo: { type: 'string', maxLength: 120 }, paused: { type: 'boolean' }, format: FORMAT } },
    annotations: hints('Set up a board', { idempotentHint: true }),
  },
];

export const BOARD_INSTRUCTIONS = `- Task boards: an app with a board gets its work from it. Before you change an app's code or design, read its board (board_list); if it has none, work as usual. Otherwise claim the task (board_take), or add what the person just asked for (board_add with start and their words) and claim that. Tasks stay in the backlog until an agent claims them. Move it as you go (board_move: start, test, then ready with what you checked, then live once it is approved and deployed), and release it if you stop. If a take is refused, do not do that work. Put things you notice in the backlog instead of doing them on the side. Only the person approves: use board_answer only for what they said, with their words.`;

export const isBoardTool = (name) => BOARD_TOOLS.some((t) => t.name === name);

const DO = { board_add: 'add', board_take: 'take', board_set: 'board' };
const KEEP = ['board', 'ref', 'agent', 'agent_link', 'note', 'checked', 'link', 'words', 'by', 'start', 'title', 'details', 'kind', 'col', 'before', 'name', 'prefix', 'repo', 'paused'];

/** What a board tool call sends to brain.key_board_do, or { error }. */
export function stepFrom(name, a) {
  const steps = BOARD_TOOLS.find((t) => t.name === name)?.inputSchema.properties.step?.enum;
  if (steps && !steps.includes(a.step)) return { error: `${name} needs a step: ${steps.join(', ')}.` };
  if (name === 'board_answer' && !String(a.words || '').trim()) return { error: "board_answer needs the person's own words." };
  for (const k of ['link', 'agent_link']) if (a[k] && !/^https:\/\/[^ ]+$/.test(a[k])) return { error: `${k} must be an https address.` };
  if (a.kind && !['new', 'fix', 'care'].includes(a.kind)) return { error: 'kind is new, fix or care.' };
  if (name === 'board_set' && a.prefix && !/^[A-Za-z]{2,5}$/.test(a.prefix)) return { error: 'prefix is two to five letters.' };
  const p = { do: DO[name] || a.step };
  for (const k of KEEP) if (a[k] !== undefined && a[k] !== null) p[k] = a[k];
  // The person's say is theirs, not the agent's that passed it on.
  if (name === 'board_answer') { delete p.by; delete p.agent; }
  return p;
}

const line = (t) => `- ${t.ref} ${t.title}${t.kind === 'fix' ? ' [fix]' : ''}${t.agent ? `, ${t.agent}` : ''}${t.col === 'for_you' ? (t.approved ? ' [approved, not live yet]' : ' [waits for the person]') : ''}${t.note ? `: ${t.note}` : ''}`;

/** The boards as lines Claude can read. */
export function boardsText(boards, one) {
  if (!boards.length) return one ? `There is no board called ${one}. board_set makes one.` : 'There are no boards yet. board_set makes one.';
  return boards.map((b) => {
    const parts = COLS.map(([col, title]) => {
      let ts = b.tasks.filter((t) => t.col === col);
      const all = ts.length;
      if (!one && (col === 'backlog' || col === 'live')) ts = ts.slice(0, 5);
      return all ? `${title} (${all})\n${ts.map((t) => line(t) + (one && t.details ? `\n  ${t.details.replace(/\s+/g, ' ')}` : '')).join('\n')}${ts.length < all ? `\n  and ${all - ts.length} more` : ''}` : '';
    }).filter(Boolean);
    return `${b.name} (${b.key})${b.paused ? ' PAUSED' : ''}\n${parts.join('\n') || 'Nothing on it.'}`;
  }).join('\n\n');
}

const NEXT = {
  todo: 'You claimed it. Next: board_move start when you begin.',
  doing: 'Next: build it, then board_move test.',
  testing: 'Next: try it for real, then board_move ready with what you checked, or fix with what you found.',
};

/** One task after a step, as a line or two Claude can read. */
export function taskText(t) {
  if (t.deleted) return `${t.ref} is deleted.`;
  if (t.none) return `Nothing in the backlog of ${t.name} is free to claim.`;
  const where = COLS.find(([c]) => c === t.col)?.[1] || t.col;
  return [`${t.ref} ${t.title}: ${t.col === 'live' ? 'Live' : where}${t.agent ? `, ${t.agent}` : ''}${t.already ? ' (it already was)' : ''}`, t.details, t.approved && t.col === 'for_you' ? 'Approved. Next: deploy it, then board_move live.' : NEXT[t.col]].filter(Boolean).join('\n');
}

/** Runs a board tool. `rpc(fn, args)` calls the brain as the key's person. */
export async function callBoard(name, a, { rpc, h, text }) {
  const json = a.format === 'json';
  if (name === 'board_list') {
    const one = String(a.board || '').trim() || null;
    const boards = (await rpc('key_boards', { key_hash: h, only_board: one })) || [];
    return text(json ? JSON.stringify(boards) : boardsText(boards, one));
  }
  const p = stepFrom(name, a);
  if (p.error) return text(p.error, true);
  const r = await rpc('key_board_do', { key_hash: h, p });
  if (json) return text(JSON.stringify(r));
  return text(name === 'board_set' ? `${r.name} has a board (${r.key}, numbers start with ${r.prefix})${r.paused ? ', paused' : ''}.` : taskText(r));
}
