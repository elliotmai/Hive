/*
 * The house for Ask Hive (never the Brain connector): temperatures from the
 * House Sensors readings, and the three Govee plugs.
 *
 * Temperatures are read from pool.readings as the person (sensors report °C,
 * spoken in °F). A plug is switched by putting a request in brain.plug_requests
 * (supabase/migrations/20270102010000_plug_queue.sql); Home Assistant at home
 * collects it (netlify/lib/plugQueue.mjs) and reports back. Nothing at home is
 * reachable from the internet. Only these three plugs, only on or off.
 */
export const PLUGS = ['Living Room Light 1', 'Living Room Light 2', 'Laundry Room Light'];
const STALE_S = 30 * 60;
const WINDOW_S = 3 * 3600;
const WAIT_MS = 2500;
const POLL_MS = 500;

const MIN_F = -40;
const MAX_F = 176;
const toF = (c) => (typeof c === 'number' ? (c * 9) / 5 + 32 : null);
const plausible = (f) => (typeof f === 'number' && Number.isFinite(f) && f >= MIN_F && f <= MAX_F ? f : null);
const ago = (s) => (s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} hours ago`);

/** Latest value per key across raw rows (newest first), with the time it was seen. */
export function latestByKey(rows) {
  const out = {};
  for (const r of rows) {
    for (const [k, v] of Object.entries(r.data || {})) {
      if (typeof v !== 'number' || k === 'unix_timestamp' || k === 'timestamp') continue;
      if (!(k in out)) out[k] = { v, ts: Number(r.ts) };
    }
  }
  return out;
}

/** The sentence-per-sensor answer; pure so it can be tested. */
export function tempsText({ sensors, rows, nowS, only }) {
  const latest = latestByKey(rows);
  const lines = [];
  const q = String(only || '').trim().toLowerCase();
  for (const s of sensors) {
    const d = s.data || {};
    if (d.alive === false) continue;
    const name = d.displayName || s.id;
    if (q && !`${name} ${d.location || ''}`.toLowerCase().includes(q)) continue;
    const got = latest[s.id];
    const f = got && plausible(toF(got.v));
    if (f == null) { lines.push(`- ${name}: no recent reading`); continue; }
    const age = nowS - got.ts;
    lines.push(`- ${name}${d.location ? ` (${d.location})` : ''}: ${Math.round(f)}°F, ${ago(age)}${age > STALE_S ? ' (old reading, the sensor may be offline)' : ''}`);
  }
  const o = latest.outside_temp_f;
  if (!q || /outside|outdoor|weather/.test(q)) {
    const hum = latest.outside_humidity;
    const f = o && plausible(o.v);
    if (f != null) lines.push(`- Outside: ${Math.round(f)}°F${hum ? `, humidity ${Math.round(hum.v)}%` : ''}, ${ago(nowS - o.ts)}`);
  }
  return lines.length ? lines.join('\n') : 'No sensor readings match.';
}

export const actions = [
  {
    name: 'house_temps',
    title: 'House temperatures',
    description: 'Current temperatures from the house sensors (each room, the pool and outside), in °F, with how old each reading is. Give `sensor` (a room or sensor name) to narrow to one. A reading marked old may be a sensor that went offline: say so.',
    inputSchema: { type: 'object', properties: { sensor: { type: 'string', maxLength: 60, description: 'Part of a sensor or room name.' } } },
    async run(ctx, a) {
      const nowS = Math.floor(ctx.now() / 1000);
      const { sensors, rows } = await ctx.as(async (tx) => {
        const [h] = await tx`select core.my_household() as id`;
        if (!h?.id) return { sensors: [], rows: [] };
        return {
          sensors: await tx`select id, data from pool.sensors where household_id = ${h.id} order by id`,
          rows: await tx`select ts, data from pool.readings where household_id = ${h.id} and tier = 'raw' and ts > ${nowS - WINDOW_S} order by ts desc limit 60`,
        };
      });
      if (!sensors.length) return 'No house sensors are set up for this household.';
      return tempsText({ sensors, rows, nowS, only: a.sensor });
    },
  },
  {
    name: 'plug_set',
    title: 'Switch a smart plug',
    description: `Turn one of three plugs on or off right away (no draft): ${PLUGS.join(', ')}. Nothing else can be switched. It reaches the house through Home Assistant, so say exactly what the result says: done and changed, already that way, failed, or sent but not confirmed yet.`,
    inputSchema: {
      type: 'object',
      properties: { plug: { type: 'string', enum: PLUGS }, action: { type: 'string', enum: ['on', 'off'] } },
      required: ['plug', 'action'],
    },
    async run(ctx, a, { wait = (ms) => new Promise((r) => setTimeout(r, ms)), waitMs = WAIT_MS } = {}) {
      if (!PLUGS.includes(a.plug)) return { error: `Only these plugs can be switched: ${PLUGS.join(', ')}.` };
      if (a.action !== 'on' && a.action !== 'off') return { error: 'The action is on or off.' };
      const [r] = await ctx.as((tx) => tx`select brain.plug_request(${a.plug}, ${a.action}) as id`);
      const deadline = Date.now() + waitMs;
      for (;;) {
        await wait(POLL_MS);
        const [s] = await ctx.as((tx) => tx`select * from brain.plug_status(${r.id})`);
        if (s?.status === 'done') return s.changed === false ? `${a.plug} was already ${a.action}.` : `${a.plug} is now ${a.action}.`;
        if (s?.status === 'failed') return `Home Assistant could not switch ${a.plug}${s.detail ? `: ${s.detail}` : ''}.`;
        if (s?.status === 'expired') return `Nothing at home picked that up, so ${a.plug} was not switched. Home Assistant may be offline.`;
        if (Date.now() >= deadline) return `I sent the request to switch ${a.plug} ${a.action}, but Home Assistant has not confirmed yet. It is dropped after 30 seconds if nothing picks it up.`;
      }
    },
  },
];
