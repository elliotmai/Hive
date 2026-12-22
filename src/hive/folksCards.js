/*
 * The card file's numbers, kept apart from the canvas so they can be tested:
 * how the cards are ordered, where each card's top edge sits as the stack
 * moves, and the inverse (so a card follows the finger that holds it).
 */
export const STRIP = 56; // how much of each card shows once it is not the front one
export const SORTS = [['soon', 'Soonest'], ['name', 'A to Z']];

/** People in card order. `nextOf` maps a person id to their next date ({ days }); people with no date go last when sorting by soonest. */
export function orderPeople(people, nextOf, sort = 'soon') {
  const when = (p) => (nextOf.get(p.id) ? nextOf.get(p.id).days : 9999);
  const byName = (a, b) => a.name.localeCompare(b.name);
  return [...people].sort(sort === 'name' ? byName : (a, b) => when(a) - when(b) || byName(a, b));
}

/** Top edge of a card `d` places from the front (negative = above). `t0` is the front card's top, `ch` its height. */
export function cardTop(d, t0, ch) {
  const above = t0 - STRIP;
  const below = t0 + ch + 10;
  if (d <= -1) return above + (d + 1) * STRIP;
  if (d < 0) return above + (t0 - above) * (d + 1);
  if (d < 1) return t0 + (below - t0) * d;
  return below + (d - 1) * STRIP;
}

/** The inverse of cardTop: the offset whose top edge sits at `y`. */
export function offsetAt(y, t0, ch) {
  const knots = [-4, -3, -2, -1, 0, 1, 2, 3, 4];
  let prev = knots[0];
  let prevY = cardTop(prev, t0, ch);
  for (let i = 1; i < knots.length; i += 1) {
    const ky = cardTop(knots[i], t0, ch);
    if (y <= ky) return prev + ((y - prevY) / (ky - prevY)) * (knots[i] - prev);
    prev = knots[i];
    prevY = ky;
  }
  return 4 + (y - prevY) / STRIP;
}

/** A position held past either end of the stack gives way slowly, then springs back. */
export function rubber(pos, last) {
  if (pos < 0) return pos * 0.35;
  if (pos > last) return last + (pos - last) * 0.35;
  return pos;
}

const PASTEL = ['#e0a08a', '#8fb7d8', '#8cb48a', '#b394c4', '#d6b3a4', '#9fc3c0', '#c4a3b8', '#a8b8d8'];
/** A person's avatar color on the dark cards (the same name always gets the same one). */
export const pastelOf = (name) => PASTEL[[...String(name)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PASTEL.length];

/** Date kinds on a card: the color of the edge and the dot. No gold. */
export const KIND_COLOR = { birthday: '#e0a08a', anniversary: '#b394c4', other: '#8cb48a' };
