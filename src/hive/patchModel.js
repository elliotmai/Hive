/**
 * The Settings patch bay as data (PatchBay.jsx draws it): Google accounts are
 * jacks on one row, the tools that use them are jacks on the other, and a cable
 * between two means "this account feeds that tool". Pure, so it can be tested
 * without a browser.
 *
 * Each cable is one switch on a linked account (netlify/lib/googleAccounts.mjs):
 * Calendar is calendar_on, Tasks is tasks_on, Household is share_household.
 */

export const TOOLS = [
  { id: 'calendar', label: 'Calendar', field: 'calendar_on' },
  { id: 'tasks', label: 'Tasks', field: 'tasks_on' },
  { id: 'house', label: 'Household', field: 'share_household' },
];

export const toolOf = (id) => TOOLS.find((t) => t.id === id);

/** The shared ranch account and the addresses that land in it (one Google sign-in, five addresses). */
export const RANCH_EMAIL = 'ranch@flyingdoublemranch.com';
export const RANCH_ADDRESSES = [
  { name: 'ranch', note: 'The address you sign in with' },
  { name: 'household', note: 'Shared calendars, tasks and planning' },
  { name: 'galaxyfarm', note: 'The GLXY halter and show business' },
  { name: 'chickens', note: 'Egg orders, later meat orders' },
  { name: 'orders', note: 'Every receipt' },
];
export const isRanch = (email) => String(email || '').trim().toLowerCase() === RANCH_EMAIL;

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** "alex.okafor@gmail.com" reads as Alex, gmail.com; "ranch@flyingdoublemranch.com" as Ranch. */
export function accountLabel(email) {
  const [local = '', domain = ''] = String(email || '').split('@');
  const first = local.split(/[._+-]/)[0] || local;
  return { name: cap(first.toLowerCase()), sub: domain.toLowerCase() };
}

/** Which cables are plugged in: one per account and tool whose switch is on. */
export function linksOf(accounts) {
  const out = [];
  for (const a of accounts || []) for (const t of TOOLS) if (a[t.field]) out.push({ s: a.id, t: t.id, key: `${a.id}|${t.id}` });
  return out;
}

const join = (parts) => {
  const list = parts.filter(Boolean);
  return list.length < 2 ? list : list.flatMap((p, i) => (i === list.length - 1 ? [' and ', p] : i ? [', ', p] : [p]));
};

/**
 * The sentence under the panel, as pieces ({ text, strong }) so the names can
 * be bold. `sel` is { k: 'src' | 'tool', id } or null; `others` are the names
 * of the other people in the household.
 */
export function feedsText(sel, accounts, others = []) {
  const accts = accounts || [];
  const seen = others.length ? (others.length < 2 ? others[0] : `${others.slice(0, -1).join(', ')} and ${others[others.length - 1]}`) : 'Your household';
  const t = (text) => ({ text });
  const b = (text) => ({ text, strong: true });
  if (!accts.length) return [t('No Google account is linked yet. Tap the plus to link one.')];
  if (!sel) return [t('Tap an account or a tool to start.')];
  if (sel.k === 'src') {
    const a = accts.find((x) => x.id === sel.id);
    if (!a) return [t('Tap an account or a tool to start.')];
    const name = accountLabel(a.email).name;
    const on = TOOLS.filter((x) => a[x.field]);
    if (a.status === 'reconnect') return [b(name), t(' needs linking again before it can feed anything.')];
    if (!on.length) return [b(name), t(' isn’t plugged into anything yet. Tap a tool to plug it in.')];
    const pieces = join(on.map((x) => b(x.label)));
    const tail = a.share_household ? ` ${seen} can see it.` : ' Only you see it.';
    return [b(name), t(' feeds '), ...pieces.map((p) => (typeof p === 'string' ? t(p) : p)), t('.' + tail)];
  }
  const tool = toolOf(sel.id);
  if (!tool) return [t('Tap an account or a tool to start.')];
  const feeding = accts.filter((a) => a[tool.field]);
  if (!feeding.length) {
    return tool.id === 'house'
      ? [t('Nothing is shared with your household yet. Tap an account to share it.')]
      : [b(tool.label), t(' has no account yet. Tap an account to plug it in.')];
  }
  const names = join(feeding.map((a) => b(accountLabel(a.email).name))).map((p) => (typeof p === 'string' ? t(p) : p));
  return tool.id === 'house'
    ? [t(`${seen} can see `), ...names, t('.')]
    : [b(tool.label), t(' shows '), ...names, t('.')];
}

/** A cable from an account jack down to a tool jack: an S curve that leaves and arrives straight. */
export function cablePath(x1, y1, x2, y2) {
  const c = Math.max(36, Math.abs(y2 - y1) * 0.6);
  const f = (n) => n.toFixed(1);
  return `M${f(x1)} ${f(y1)} C${f(x1)} ${f(y1 + c)} ${f(x2)} ${f(y2 - c)} ${f(x2)} ${f(y2)}`;
}

/**
 * Where every cable and plug goes, from the jacks' centers. Cables meeting at
 * one tool jack fan out a little, so each stays visible; each account jack
 * gets one plug, each cable end its own plug at the tool.
 */
export function layoutCables(links, srcPos, toolPos) {
  const live = links.filter((l) => srcPos[l.s] && toolPos[l.t]);
  const perT = {};
  const perS = {};
  live.forEach((l) => { (perT[l.t] ??= []).push(l.s); (perS[l.s] ??= []).push(l.t); });
  const cables = live.map((l) => {
    const a = srcPos[l.s];
    const b = toolPos[l.t];
    const ib = perT[l.t].indexOf(l.s) - (perT[l.t].length - 1) / 2;
    const ia = perS[l.s].indexOf(l.t) - (perS[l.s].length - 1) / 2;
    const x1 = a.x + ia * 1.5;
    const x2 = b.x + ib * 9;
    return { key: l.key, s: l.s, t: l.t, d: cablePath(x1, a.y, x2, b.y), end: { x: x2, y: b.y } };
  });
  const plugs = [];
  Object.keys(perS).forEach((s) => plugs.push({ key: `s:${s}`, s, x: srcPos[s].x, y: srcPos[s].y }));
  cables.forEach((c) => plugs.push({ key: `t:${c.key}`, s: c.s, t: c.t, x: c.end.x, y: c.end.y }));
  return { cables, plugs };
}

/** "Checked 3:12 PM" today, "Checked Tue 3:12 PM" otherwise. */
export function checkedText(iso, now = new Date()) {
  if (!iso) return 'Working.';
  const d = new Date(iso);
  const today = now.toDateString() === d.toDateString();
  const when = today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  return `Working. Checked ${when}.`;
}
