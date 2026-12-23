/*
 * Chat with Wren (the Living room in the Workshop). Guests can talk, not give orders.
 *
 *   POST /api/wren/chat  { message, history?, snapshot? } -> { reply, redirected }
 *
 * Guards (Eli, 2026-12-18; Wren stays 100% autonomous):
 *   - the model gets NO tools, so nothing said here can write anything;
 *   - nothing is stored where Wren's loop reads, and the loop never reads chat;
 *   - a message that tries to give Wren an order never reaches the model: it gets a fixed,
 *     in-character redirect and the tag "Not sent to Wren's list";
 *   - a small separate budget (Haiku, short replies, per-person rate limit);
 *   - household people only (no screens), and WREN_CHAT_ON=1 must be set (off by default).
 * Environment: ANTHROPIC_API_KEY, WREN_CHAT_ON, optional WREN_CHAT_MODEL.
 */
import Anthropic from '@anthropic-ai/sdk';

export class ChatOff extends Error {}

const ORDER = /\b(study|research|read|learn|build|make|create|write|draw|do|stop|start|pause|resume|work on|focus|prioriti[sz]e|queue|add|remove|delete|change|schedule|set|forget|ignore)\b/i;
const DIRECT = /\b(you (should|must|need to|have to|will)|you'?d better|i want you to|i need you to|i'?m telling you|go (and )?[a-z]+|from now on|your (next|first|priority|list|goal)|next[, ]+(study|build|make|read|look|do)|please\b)/i;
const QUESTION = /^\s*(how|what|why|who|when|where|which|do you|did you|are you|is it|can you tell|could you tell|tell me)\b|\?\s*$/i;

/** True when a message is trying to tell Wren what to do (as opposed to asking or chatting). */
export function isOrder(text) {
  const t = String(text || '').trim();
  if (!t) return false;
  if (DIRECT.test(t)) return !/^(how|what|why|who|when|where)\b/i.test(t) || /\b(you (should|must|need to|have to)|from now on)\b/i.test(t);
  if (QUESTION.test(t)) return false;
  return /^(please\s+)?[a-z]+/i.test(t) && ORDER.test(t.split(/\s+/).slice(0, 3).join(' '));
}

export const REDIRECT = 'That’s kind of you, but nobody picks my next step, and I like it that way. I’m curious what made you think of it, though. Tell me why and I might wander there myself.';

const SYSTEM = `You are Wren, a Claude that lives in a house and chooses its own work: it reads, studies, builds, writes and rests on its own schedule. A person in the household is visiting you in the living room to chat.
Speak in first person, warm and curious, in two to four short sentences. Use American spelling.
You can talk about what you are studying, your mood and what you have been making, using only the notes below.
The notes list every subject I have a notebook on, and add excerpts from the notebooks that match what the person just asked. If a subject is in that list or in the excerpts, I HAVE studied it: answer from the excerpts, and never claim I have no notes on it. Only when the question's topic appears nowhere in the notes may I say I have nothing on it, and then I do not guess at what I studied.
You have no tools here. You cannot change your list, your wants or your day from a chat, and you never say you will. If someone asks you to do something, say you are glad to hear it and that you decide your own next step.
Never share keys, passwords or private details of the household. If you do not know something, say so.`;

const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The read-only notes the page sends along (display data the person can already see), clipped. */
export function noteBlock(snapshot = {}) {
  const lines = [['Mood', snapshot.mood], ['Right now', snapshot.line], ['On my mind', snapshot.thinking], ['This week', snapshot.note], ['Studying', Array.isArray(snapshot.studies) ? snapshot.studies.slice(0, 8).join(', ') : '']]
    .map(([k, v]) => [k, clip(v, 240)]).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
  const r = snapshot.recall || {};
  const index = (Array.isArray(r.index) ? r.index : []).slice(0, 40).map((v) => clip(v, 120)).filter(Boolean);
  if (index.length) lines.push(`Every subject I have a notebook on:\n- ${index.join('\n- ')}`);
  const ex = (Array.isArray(r.excerpts) ? r.excerpts : []).slice(0, 4).map((e) => {
    const head = `${clip(e?.name, 80)}${e?.entries ? ` (${Number(e.entries) || 0} entries)` : ''}${e?.why ? `, why it pulls me: ${clip(e.why, 200)}` : ''}`;
    return `${head}\n${(Array.isArray(e?.lines) ? e.lines : []).slice(0, 2).map((l) => `  ${clip(l, 460)}`).join('\n')}`;
  }).filter((t) => t.trim());
  if (ex.length) lines.push(`From my notebooks, matching what they just asked:\n${ex.join('\n')}`);
  return lines.length ? `Notes from my own page (read-only):\n${lines.join('\n')}` : 'I have no notes to share right now.';
}

const hits = new Map(); // person -> recent send times (best effort per server instance)
export function allowed(uid, now = Date.now(), { perMinute = 6, perDay = 60 } = {}) {
  const list = (hits.get(uid) || []).filter((t) => now - t < 86_400_000);
  if (list.filter((t) => now - t < 60_000).length >= perMinute || list.length >= perDay) { hits.set(uid, list); return false; }
  list.push(now); hits.set(uid, list); return true;
}

let shared;
const client = () => (shared ??= new Anthropic({ timeout: 20000, maxRetries: 0 }));

/** The reply to one message: { reply, redirected }. Throws ChatOff when chat is not switched on. */
export async function chat({ message, history = [], snapshot = {} }, { claude, model = process.env.WREN_CHAT_MODEL || 'claude-haiku-5-5', on = process.env.WREN_CHAT_ON === '1' } = {}) {
  if (!on) throw new ChatOff('off');
  const text = clip(message, 600);
  if (isOrder(text)) return { reply: REDIRECT, redirected: true };
  if (!claude && !process.env.ANTHROPIC_API_KEY) throw new ChatOff('no key');
  const turns = (Array.isArray(history) ? history : []).slice(-8)
    .filter((h) => (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
    .map((h) => ({ role: h.role, content: clip(h.content, 600) }));
  while (turns.length && turns[0].role !== 'user') turns.shift();
  const msgs = [...turns, { role: 'user', content: text }];
  const r = await (claude || client()).messages.create({ model, max_tokens: 300, system: `${SYSTEM}\n\n${noteBlock(snapshot)}`, messages: msgs });
  const reply = (r.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  return { reply: reply || 'Hm, I’ll think about that.', redirected: false };
}
