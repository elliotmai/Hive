import { CATALOG, GROUPS } from '../config/catalog.js';

/* The laptop workspace's rules, apart from React so they can be tested (deskModel.test.js). */

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const MOD = mac ? '⌘' : 'Ctrl';
export const ALT = mac ? '⌥' : 'Alt';

/** Hive's own tools that can take a side of the screen (Settings opens as a sheet, so it can't). */
export const PANE_TOOLS = ['board', 'brain', 'insights', 'finances', 'jobs', 'calendar', 'hivetasks', 'notes', 'folks', 'land', 'flights', 'auctions', 'workshop'];

/** What can sit in a pane: Hive's own tools above, and apps that are framed, with an address, not opened in a tab. */
export const paneable = (id, inTab) => (CATALOG[id]?.native
  ? PANE_TOOLS.includes(id)
  : !!CATALOG[id]?.url && CATALOG[id]?.frame !== false && !inTab(id));

/**
 * The sidebar's order: your dock first (numbered for Alt 1–9), then every
 * other app by group. Apps you removed from the home screen still show here:
 * the sidebar is the complete list, like the App Library.
 */
export function railOrder(layout, apps = Object.keys(CATALOG)) {
  const pinned = layout.dock.filter((i) => i.k === 'app' && apps.includes(i.key)).map((i) => i.key);
  const seen = new Set(pinned);
  const groups = Object.entries(GROUPS).map(([name, ids]) => {
    const mine = ids.filter((id) => apps.includes(id) && !seen.has(id));
    mine.forEach((id) => seen.add(id));
    return { name, apps: mine };
  }).filter((g) => g.apps.length);
  const rest = apps.filter((id) => !seen.has(id));
  if (rest.length) groups.push({ name: 'More', apps: rest });
  return { pinned, groups, numbered: [...pinned, ...groups.flatMap((g) => g.apps)].slice(0, 9) };
}

/** Whether a key press is someone typing (shortcuts stay out of the way). */
export const typing = (e) => {
  const t = e.target;
  return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
};
