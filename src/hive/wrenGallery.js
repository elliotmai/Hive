/**
 * Wren's pictures and CAD files. Wren publishes what it makes to its own public
 * GitHub repo (elliotmai/wren, projects/<project>/<file>), so the app lists the
 * repo tree and shows the images straight from raw.githubusercontent.com.
 * No server, no keys.
 */
export const WREN_REPO = 'elliotmai/wren';
const RAW = `https://raw.githubusercontent.com/${WREN_REPO}/main/`;
const PAGE = `https://github.com/${WREN_REPO}/blob/main/`;
const IMAGE = /\.(svg|png)$/i;
const CAD = /\.(scad|stl|obj)$/i;

const words = (s) => s.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** From the repo's file paths: { images, cad }, each [{ path, title, project, src, page }], newest folders last-listed first. */
export function pictureList(paths) {
  const mk = (p) => {
    const [, project = '', ...rest] = p.split('/');
    return { path: p, title: cap(words(rest.join(' ') || p)), project: cap(words(project)), src: RAW + p.split('/').map(encodeURIComponent).join('/'), page: PAGE + p.split('/').map(encodeURIComponent).join('/') };
  };
  const mine = paths.filter((p) => /^projects\/[^/]+\/.+/.test(p));
  return { images: mine.filter((p) => IMAGE.test(p)).map(mk).reverse(), cad: mine.filter((p) => CAD.test(p)).map(mk).reverse() };
}

let cached = null;
/** Fetch the tree once per page load (GitHub's anonymous limit is plenty for that). */
export async function loadPictures() {
  if (cached) return cached;
  const r = await fetch(`https://api.github.com/repos/${WREN_REPO}/git/trees/main?recursive=1`, { headers: { Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  const j = await r.json();
  cached = pictureList((j.tree || []).filter((t) => t.type === 'blob').map((t) => t.path));
  return cached;
}
