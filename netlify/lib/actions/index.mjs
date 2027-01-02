/*
 * The chatbot's tools: reads and changes in the household's apps, offered
 * through the Hive Brain connector (../brainMcp.mjs) and, later, Ask Hive.
 *
 * A read answers at once. A change never happens in one call: its tool only
 * drafts it (brain.drafts, supabase/migrations/20261130000000_hive_actor.sql)
 * and answers with what it would do and a draft id. Claude shows that to the
 * person, and only when they say yes calls `confirm` with the id. A draft is
 * confirmed at most once, and each app write is keyed by the draft, so a
 * retry can't add anything twice.
 *
 * Every tool runs as the person (./person.mjs): in the database with their
 * own role and claims, in other apps with a Hive pass for them.
 */
import { createHash } from 'node:crypto';
import { asUser, passHeader } from '../hiveUser.mjs';
import { urls } from '../shared.mjs';
import { actions as kitchenActions, commitKitchen } from './kitchen.mjs';
import { actorDb, asPerson, personById, personFor, Unconfigured } from './person.mjs';
import { actions as farmActions, commitFarm, commitFarmWrite } from './farm.mjs';
import { actions as calendarActions } from './calendar.mjs';
import { actions as decisionActions } from './decisions.mjs';
import { actions as wanderActions, commitWander } from './wander.mjs';
import { actions as learnleafActions, commitLearnleaf } from './learnleaf.mjs';
import { actions as folksActions, commitFolks } from './folks.mjs';
import { actions as taskActions, commitTask } from './tasks.mjs';
import { actions as noteActions, commitNote } from './notes.mjs';
import { actions as flightActions, commitFlight } from './flights.mjs';
import { actions as auctionActions, commitAuction } from './auctions.mjs';
import { actions as factActions, commitFacts } from './facts.mjs';
import { actions as privateActions } from './private.mjs';
import { actions as brainActions } from './brain.mjs';
import { actions as landActions } from './land.mjs';
import { actions as houseActions } from './house.mjs';

export const ACTIONS = [...wanderActions, ...kitchenActions, ...farmActions, ...learnleafActions, ...calendarActions, ...taskActions, ...noteActions, ...folksActions, ...flightActions, ...auctionActions, ...factActions, ...decisionActions];
// Tools only Ask Hive in the app may call (money, job search): never offered to the Brain connector.
export const ASK_ONLY = [...privateActions, ...brainActions, ...landActions, ...houseActions];
const ASK_ONLY_NAMES = new Set(ASK_ONLY.map((a) => a.name));
const BY_NAME = new Map([...ACTIONS, ...ASK_ONLY].map((a) => [a.name, a]));
const COMMIT = { trip: commitWander, 'item-change': commitWander, 'item-remove': commitWander, travel: commitWander, stay: commitWander, event: commitWander, idea: commitWander, recipe: commitKitchen, shopping: commitKitchen, 'meal-add': commitKitchen, 'meal-change': commitKitchen, 'meal-remove': commitKitchen, 'shopping-tick': commitKitchen, inventory: commitKitchen, 'inventory-remove': commitKitchen, chores: commitFarm, 'farm-write': commitFarmWrite, learnleaf: commitLearnleaf, 'folks-note': commitFolks, 'folks-gift': commitFolks, 'task-write': commitTask, 'note-write': commitNote, 'flight-write': commitFlight, 'auction-write': commitAuction, 'ask-fact': commitFacts };

const DRAFT_NOTE = 'This is only a draft: nothing is saved yet. Show the person exactly what it would do, and call confirm with the draft id only after they say yes. If they want changes, draft again.';

export const CONFIRM_TOOL = {
  name: 'confirm',
  title: 'Save a confirmed draft',
  description: 'Save a change a Hive tool drafted, after the person has seen the draft and said yes. Never call it without their yes in this conversation. A draft lasts a day and saves once.',
  inputSchema: {
    type: 'object',
    properties: { draft_id: { type: 'string', pattern: '^[0-9a-fA-F-]{36}$', description: 'The draft id the tool gave.' } },
    required: ['draft_id'],
  },
  annotations: { title: 'Save a confirmed draft', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};

/** The tool definitions, as MCP lists them. */
export const ACTION_TOOLS = [
  ...ACTIONS.map((a) => ({
    name: a.name,
    title: a.title,
    description: a.write ? `${a.description}\n\n${DRAFT_NOTE}` : a.description,
    inputSchema: a.inputSchema,
    // Drafting changes nothing, so even a write tool's own call is read-only.
    annotations: { title: a.title, readOnlyHint: true, openWorldHint: false },
  })),
  CONFIRM_TOOL,
];

export const isActionTool = (name) => name === 'confirm' || (BY_NAME.has(name) && !ASK_ONLY_NAMES.has(name));

/** The tool definitions Ask Hive may give Claude: the connector's, plus the ask-only ones. */
export const ASK_TOOLS = [
  ...ACTION_TOOLS,
  ...ASK_ONLY.map((a) => ({ name: a.name, title: a.title, description: a.description, inputSchema: a.inputSchema, annotations: { title: a.title, readOnlyHint: true, openWorldHint: false } })),
];

const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });

/** The app write key for a draft: stable, short, and the same on every retry. */
export const draftKey = (id) => createHash('sha256').update(`hive-draft:${id}`).digest('hex').slice(0, 20);

/** The context a tool runs in, for one person. */
export function contextFor(person, { db = () => actorDb(), fetchImpl = fetch, now = () => Date.now(), tz = 'America/Chicago', lookup = personById } = {}) {
  const BASES = { kitchenhub: urls.kitchenhub, galaxyfarm: urls.galaxyfarm, ourden: urls.ourden, learnleaf: urls.learnleaf };
  // The household's old site-wide token, only where an app hasn't learned passes.
  // Never LearnLeaf's: LEARNLEAF_TOKEN is one person's, and these calls act for whoever is asking.
  const TOKENS = { galaxyfarm: 'GALAXYFARM_TOKEN' };
  return {
    person,
    tz,
    now,
    as: (fn) => asPerson(db(), person, fn),
    /** Another household member, to call an app for them (the shared calendar). */
    personById: (uid) => lookup(uid),
    /** Call an app's board API as the person (or `as`, someone else in the household). */
    async fetchApp(app, path, { method = 'GET', body, as = person, timeoutMs = 9000 } = {}) {
      const base = BASES[app];
      if (!base) throw new Error(`No way to reach ${app}`);
      const call = async (headers) => {
        const res = await fetchImpl(`${base()}${path}`, {
          method,
          headers: { ...headers, 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        return { status: res.status, body: await res.json().catch(() => null) };
      };
      if (TOKENS[app]) {
        // asUser retries a refused pass with the token; it expects a Response-like status.
        return asUser(as, app, TOKENS[app], call);
      }
      return call(passHeader(as, app));
    },
  };
}

/** A draft as Claude sees it. */
export function draftText(draft, { summary, warnings = [] }) {
  return [
    summary,
    ...(warnings.length ? ['', ...warnings.map((w) => `Check: ${w}`)] : []),
    '',
    `Draft id: ${draft.id}`,
    DRAFT_NOTE,
  ].join('\n');
}

/**
 * Keep a draft. `from` marks one made from an email by the inbox watcher
 * ({ source: 'inbox', ref: <message id> }): it waits a week for the person to
 * approve it in Hive, where a chat's draft lasts a day.
 */
async function saveDraft(ctx, tool, out, from = null) {
  const summary = [out.summary, ...(out.warnings || []).map((w) => `Check: ${w}`)].join('\n').slice(0, 8000);
  const [d] = from?.source === 'inbox'
    ? await ctx.as((tx) => tx`insert into brain.drafts (tool, plan, summary, source, source_ref, expires_at)
        values (${tool}, ${tx.json(out.plan)}, ${summary}, 'inbox', ${String(from.ref || '').slice(0, 100) || null}, now() + interval '7 days')
        returning id`)
    : await ctx.as((tx) => tx`insert into brain.drafts (tool, plan, summary) values (${tool}, ${tx.json(out.plan)}, ${summary}) returning id`);
  return d;
}

/**
 * Claim a draft for saving: the plan, or why not. One caller wins; a draft
 * already saved answers with what it did.
 */
async function claimDraft(ctx, id) {
  return ctx.as(async (tx) => {
    const [d] = await tx`select id, tool, plan, committed_at, dismissed_at, result, source, source_ref, expires_at < now() as lapsed from brain.drafts where id = ${id}`;
    if (!d) return { error: 'No draft with that id for you.' };
    if (d.committed_at) return { done: d.result || 'That draft was already saved.' };
    if (d.lapsed) return { error: `That draft has lapsed (${d.source === 'inbox' ? 'drafts from email last a week' : 'drafts last a day'}). Draft it again.` };
    if (d.dismissed_at) return { error: 'That draft was dismissed. Draft it again.' };
    const [won] = await tx`update brain.drafts set committed_at = now() where id = ${id} and committed_at is null returning id`;
    if (!won) return { done: 'That draft is being saved already.' };
    return { draft: d };
  });
}

async function finishDraft(ctx, id, result) {
  await ctx.as((tx) => tx`update brain.drafts set result = ${String(result).slice(0, 4000)} where id = ${id}`);
}

async function releaseDraft(ctx, id) {
  await ctx.as((tx) => tx`update brain.drafts set committed_at = null where id = ${id} and result is null`);
}

/**
 * Run an action tool for the caller of a brain key. Returns an MCP tool
 * result. `person` can be given (tests, Ask Hive); else it comes from the key.
 */
export async function callAction(name, a, { call, h, person, context = contextFor, from = null, onCommit = null }) {
  a = a && typeof a === 'object' ? a : {};
  try {
    person = person || (await personFor(call, h));
  } catch (e) {
    if (e.revoked) throw e;
    return text(`Hive couldn't tell who you are: ${e.message}`, true);
  }
  const ctx = context(person);
  try {
    if (name === 'confirm') {
      if (!/^[0-9a-fA-F-]{36}$/.test(String(a.draft_id || ''))) return text('confirm needs the draft id a Hive tool gave.', true);
      const c = await claimDraft(ctx, a.draft_id);
      if (c.error) return text(c.error, true);
      if (c.done) return text(c.done);
      const commit = COMMIT[c.draft.plan?.kind];
      if (!commit) return text('Hive no longer knows how to save that draft.', true);
      try {
        const result = await commit(ctx, c.draft.plan, draftKey(c.draft.id));
        await finishDraft(ctx, c.draft.id, result);
        if (onCommit) await onCommit(ctx, c.draft).catch((e) => console.warn('[actions] after confirm:', e.message));
        return text(result);
      } catch (e) {
        await releaseDraft(ctx, c.draft.id).catch(() => {});
        return text(`Not saved: ${e.message}. The draft is still open; you can confirm it again.`, true);
      }
    }
    const action = BY_NAME.get(name);
    if (!action) return null;
    if (!action.write) {
      const out = await action.run(ctx, a);
      return typeof out === 'string' ? text(out) : text(out.error, true);
    }
    const out = await action.prepare(ctx, a);
    if (out.error) return text(out.error, true);
    const draft = await saveDraft(ctx, name, out, from);
    return text(draftText(draft, out));
  } catch (e) {
    if (e instanceof Unconfigured) return text(e.message, true);
    if (e.unconfigured) return text(e.message, true);
    // A guard's refusal: the person may not change that.
    if (e.code === '42501') return text("You don't have permission to change that in the app.", true);
    throw e;
  }
}
