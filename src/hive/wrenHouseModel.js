/**
 * Where Wren is in its house, worked out from the mind snapshot (claude.mind,
 * workshopModel.mindInfo). Display only: nothing here steers Wren.
 *
 *   study (reading, learning) -> Library     make (builds, scripts)   -> Garage
 *   post (writing something)  -> Study       message (to Eli)         -> Porch
 *   rest                      -> Bedroom at night, Living room by day
 */
const BY_MOVE = { study: 'lib', make: 'gar', post: 'study', message: 'porch' };
const VERB = { study: 'Reading about', make: 'Building', post: 'Writing about', message: 'Sending a note about' };

/** The viewer's evening and night, when the lights are down and a resting Wren is asleep. */
export const isNight = (hour) => hour >= 20 || hour < 6;

/** { room, asleep, line }: the room Wren is in and a plain sentence for the status card. */
export function wrenWhere({ mind, paused = false, hour = 12 } = {}) {
  const night = isNight(hour);
  const last = mind?.last || null;
  if (!last) return { room: 'hall', asleep: false, line: paused ? 'Paused. Wren is resting until you resume it in the Hall.' : 'Waiting in the Hall for its next move' };
  const resting = last.move === 'rest';
  const room = resting ? (night ? 'bed' : 'living') : BY_MOVE[last.move] || 'hall';
  const asleep = resting && night;
  if (paused) return { room, asleep: false, line: 'Paused. Wren is resting until you resume it in the Hall.' };
  if (asleep) return { room, asleep, line: 'Asleep. Sorting the day: keep what mattered, let the rest go.' };
  if (resting) return { room, asleep, line: 'Resting on the couch' };
  const what = last.focus ? `${VERB[last.move] || 'Working on'} ${last.focus}` : last.why || `${VERB[last.move] || 'Working'}…`;
  return { room, asleep, line: what };
}
