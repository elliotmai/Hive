/**
 * Tasks and Calendar keep their instant "type it and it is added" path. Only
 * words that are clearly a question or a change to something that exists
 * ("what is due Friday", "move the hay tasks to Monday", "find a time with
 * Katy", "remember Mom is Linda") go to Ask Hive instead.
 */
const LEAD = /^(what|what's|whats|when|when's|who|who's|where|which|how|why|is|are|do|does|did|can|could|should|will|would|any|show|list|find|move|reschedule|push|postpone|reassign|assign|rename|change|mark|finish|complete|remember|forget|tell|give|summarize|count)\b/i;

export const wantsAssistant = (text) => {
  const t = String(text || '').trim();
  return t.length > 2 && (t.endsWith('?') || LEAD.test(t));
};
