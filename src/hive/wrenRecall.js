/*
 * What Wren can recall for a chat question: the interests and notebook lines that match what the person asked about.
 * The Living room chat used to get only the first eight study titles, so asking about an older subject (cicadas) made Wren
 * say it had no notes. Now every message carries a compact index of ALL interests plus the best-matching notebook excerpts.
 * Pure and display-only: it reads the same studies the page already shows, nothing is written.
 */
const STOP = new Set('the and for are but not you your yours with that this what why how who when where which have has had was were been being from about into over some any can could would should did does doing just really very much many more most like tell told say said get got its it\'s i\'m you\'re whats interested interest study studying studied studies constantly always lately keep keeps still also than then them they their there here out off too'.split(' '));

/** Lowercase words of 3+ letters without filler, crudely stemmed so "cicadas" and "cicada" meet. */
export function terms(text) {
  const words = String(text || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/);
  const out = new Set();
  for (const w of words) {
    if (w.length < 3 || STOP.has(w)) continue;
    out.add(w.replace(/(ies)$/, 'y').replace(/(ing|ed|es|s)$/, (m) => (w.length - m.length >= 4 ? '' : m)));
  }
  return [...out];
}

const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const count = (hay, t) => { let n = 0, i = hay.indexOf(t); while (i !== -1 && n < 20) { n++; i = hay.indexOf(t, i + t.length); } return n; };

/** The sentence-ish window of an entry around its first match for any term. */
function window(text, ts, max = 420) {
  const s = flat(text); const low = s.toLowerCase();
  const at = Math.min(...ts.map((t) => low.indexOf(t)).filter((i) => i >= 0), s.length);
  if (at >= s.length) return s.slice(0, max);
  const start = Math.max(0, at - 80);
  return (start ? '…' : '') + s.slice(start, start + max);
}

/**
 * { index, excerpts } for a question.
 *   index:    every interest as "Name (N notebook entries, last studied DATE)", newest first, up to 40
 *   excerpts: up to 4 interests whose name, reasons or notebooks mention what was asked, each with one or two lines
 */
export function recall(question, studies = []) {
  const list = Array.isArray(studies) ? studies : [];
  const index = list.slice(0, 40).map((x) => `${flat(x.name).slice(0, 60)} (${(x.entries || []).length} notebook ${(x.entries || []).length === 1 ? 'entry' : 'entries'}${x.updated ? `, last studied ${x.updated}` : ''})`);
  const ts = terms(question);
  if (!ts.length) return { index, excerpts: [] };
  const scored = list.map((x) => {
    const head = `${x.name} ${(x.topics || []).map((t) => t.name).join(' ')} ${x.slug}`.toLowerCase();
    const body = `${x.why} ${x.known} ${x.next}`.toLowerCase();
    let score = 0;
    for (const t of ts) score += count(head, t) * 6 + count(body, t) * 2;
    const hits = [];
    for (const e of (x.entries || [])) {
      const low = String(e.text || '').toLowerCase();
      const n = ts.reduce((a, t) => a + count(low, t), 0);
      if (n) { score += Math.min(n, 5); hits.push({ e, n }); }
    }
    hits.sort((a, b) => b.n - a.n || String(b.e.date).localeCompare(String(a.e.date)));
    return { x, score, hits };
  }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, 4);
  const excerpts = scored.map(({ x, hits }) => {
    const lines = hits.slice(0, 2).map(({ e }) => `${e.date}: ${window(e.text, ts)}`);
    if (!lines.length && x.known) lines.push(`what I know: ${flat(x.known).slice(0, 300)}`);
    return { name: flat(x.name).slice(0, 80), entries: (x.entries || []).length, why: flat(x.why).slice(0, 200), lines };
  });
  return { index, excerpts };
}
