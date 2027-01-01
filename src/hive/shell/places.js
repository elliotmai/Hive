/**
 * Where each app lives in the rain city: the painting behind its shell
 * (public/rain/NAME.webp). An app in its own repo needs only its own painting.
 * The other painted worlds are one place each, which the theme names (--world-place).
 */
export const PLACES = {
  calendar: 'dusk', hivetasks: 'kitchen', notes: 'glass', brain: 'tree', workshop: 'house', finances: 'post',
  folks: 'alley', jobs: 'path', insights: 'roofs', flights: 'sky', auctions: 'kitchen', land: 'path', settings: 'alley',
};
export const placeOf = (app) => `var(--world-place, ${PLACES[app] ? `url(/rain/${PLACES[app]}.webp)` : 'none'})`;
