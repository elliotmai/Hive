/*
 * GalaxyFarm's chores through the chatbot: today's board, and ticking chores
 * done (or back), through the same board API the fridge board uses; and the
 * chores themselves (repeating and one-off) added, changed and deleted
 * (GalaxyFarm apps/web/app/api/board/v1; Hive's netlify/functions/act.mjs).
 * The tick is the kiosk's own write, so it reaches every farm screen.
 *
 * The breeding groups go through the board API's group routes
 * (GalaxyFarm apps/web/lib/board-groups.ts), which only an owner or member
 * of the farm gets into: who is coming in which group, adding an owner and
 * their cattle, starting a group, putting our own cows in, and logging heats
 * and breedings. Each draft asks GalaxyFarm for a dry run, so what the person
 * sees is exactly what it will do; the confirm sends the same write with the
 * draft's key, and GalaxyFarm makes the same ids from it, so a retry adds
 * nothing twice.
 */
import { clip, isDate, isLocalDateTime, listOf, todayIn } from './util.mjs';
import { zonedInstant } from './calendar.mjs';

const SLOTS = ['owed', 'morning', 'midday', 'evening', 'night'];
const SLOT_NAME = { owed: 'Left from before', morning: 'Morning', midday: 'Midday', evening: 'Evening', night: 'Night' };

async function board(ctx) {
  const r = await ctx.fetchApp('galaxyfarm', '/api/board/v1');
  if (r.status !== 200) throw new Error(r.status === 401 || r.status === 403 ? "GalaxyFarm didn't let Hive in for you" : `GalaxyFarm didn't answer (${r.status})`);
  return r.body?.chores || [];
}

/** Today's chores, by time of day. */
export function choresText(chores) {
  if (!chores.length) return 'No chores on the farm board today.';
  const left = chores.filter((c) => !c.done).length;
  const out = [`${left} of ${chores.length} chores still to do today:`];
  for (const slot of [...SLOTS, null]) {
    const here = chores.filter((c) => (slot ? c.slot === slot : !SLOTS.includes(c.slot)));
    if (!here.length) continue;
    out.push(`${slot ? SLOT_NAME[slot] : 'Any time'}:`);
    for (const c of here) out.push(`- [${c.done ? 'x' : ' '}] ${c.title}${c.detail ? ` (${c.detail})` : ''} · id ${c.id}`);
  }
  return out.join('\n');
}


/* ------------------------------------------------------------------ sires */

const STANDING = { pick: 'tested clean', unproven: 'not proven (no clean defect test on file)', blocked: 'blocked' };

/** The bulls for one cow, best first, then the blocked ones with why. */
export function siresText(data) {
  const out = [`Bulls for ${data.cow.name}${data.cow.owner ? ` (${data.cow.owner}'s)` : ''}${data.breed ? `, ${data.breed} only` : ''}:`];
  for (const gap of data.pedigreeGaps || []) out.push(`Note: ${gap}`);
  const line = (s) => {
    const parts = [STANDING[s.standing] || s.standing];
    if (s.theirOwnSemen) parts.push('their own semen');
    if (s.breeds?.length) parts.push(s.breeds.join('/'));
    if (s.straws) parts.push(`${s.straws} straw${s.straws === 1 ? '' : 's'}${s.where?.length ? ` in ${s.where.join('; ')}` : ''}`);
    else parts.push('not in our tanks');
    if (typeof s.inbreedingPercent === 'number' && s.inbreedingPercent > 0) parts.push(`${s.inbreedingPercent}% inbreeding`);
    const notes = [...(s.problems || []), ...(s.cautions || [])];
    return `- ${s.name}: ${parts.join(', ')}${notes.length ? `. ${notes.join('. ')}` : ''}`;
  };
  if (!data.sires?.length) out.push('No bull can be used for her.');
  else out.push(...data.sires.map(line));
  if (data.moreOnFile) out.push(`(${data.moreOnFile} more bulls on file, not in our tanks.)`);
  if (data.blocked?.length) {
    out.push('', 'Blocked, never to be used for her:');
    out.push(...data.blocked.map(line));
  }
  out.push('', 'Plans are made on the GalaxyFarm breeding desk (Business, Plans).');
  return out.join('\n');
}


/* ----------------------------------------------------------------- animals */

const par = (p) => (p ? `${p.name}${p.regNumber ? ` (${p.regNumber})` : ''}${p.onFarm ? '' : ' [not ours]'}` : null);

/** One animal: record, parents, grandparents, calves. */
export function animalText(data) {
  const a = data.animal;
  const out = [`${a.name} · ${a.species}, ${a.sex}, ${a.status}${a.owner ? `, ${a.owner}'s` : ''}`];
  if (a.born) out.push(`Born ${a.born}${a.bornIsEstimate ? ' (estimated)' : ''}${ageOf(a.born)}`);
  const facts = [a.breed, a.color, a.tags?.length ? `tags ${a.tags.join(', ')}` : '', ...(a.registrations || [])].filter(Boolean);
  if (facts.length) out.push(facts.join(' · '));
  out.push(`Sire: ${par(a.sire) || 'not on file'}`);
  out.push(`Dam: ${par(a.dam) || 'not on file'}`);
  const gp = [['Sire\'s sire', a.sireOfSire], ["Sire's dam", a.damOfSire], ["Dam's sire", a.sireOfDam], ["Dam's dam", a.damOfDam]].filter(([, p]) => p);
  for (const [k, p] of gp) out.push(`${k}: ${par(p)}`);
  if (a.calves?.length) out.push(`Calves/offspring: ${a.calves.join(', ')}`);
  if (a.notes) out.push(`Notes: ${a.notes}`);
  return out.join('\n');
}

function ageOf(born) {
  const d = new Date(`${born}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  let months = (now.getUTCFullYear() - d.getUTCFullYear()) * 12 + now.getUTCMonth() - d.getUTCMonth();
  if (now.getUTCDate() < d.getUTCDate()) months -= 1;
  if (months < 0) return '';
  return months >= 24 ? `, ${Math.floor(months / 12)} years old` : `, ${months} months old`;
}

/* ------------------------------------------------------------------ groups */

const SERVICES = { full: 'Everything here', own_cidr: 'They do CIDRs', own_cidr_lutalyse: 'They do CIDRs and Lutalyse' };

const refusal = (r) =>
  r.status === 401 ? "GalaxyFarm didn't let Hive in for you"
    : r.status === 403 ? 'Only an owner or member of the farm can do that in GalaxyFarm'
      : r.status === 404 ? "GalaxyFarm doesn't have breeding groups through Hive yet"
        : r.body?.detail || r.body?.error || `GalaxyFarm didn't answer (${r.status})`;

async function readGroups(ctx) {
  const r = await ctx.fetchApp('galaxyfarm', '/api/board/v1/groups');
  if (r.status !== 200) throw new Error(refusal(r));
  return r.body || { groups: [], customers: [] };
}

const cowList = (cows) => (cows.length ? cows.map((c) => `${c.tag}${c.status === 'expected' ? '' : ` (${c.status})`}`).join(', ') : 'none listed');

/** The open groups, who is coming, and the customers to pick an owner from. */
export function groupsText(data) {
  const groups = data.groups || [];
  if (!groups.length) return 'No open breeding groups in GalaxyFarm. farm_new_group starts one.';
  const out = [];
  for (const g of groups) {
    const when = g.phase === 'before' ? `starts ${g.startsOn} (in ${-g.day} day${g.day === -1 ? '' : 's'})` : `started ${g.startsOn}, day ${g.day} (${g.phase.replace('_', ' ')})`;
    out.push(`${g.name}${g.current ? ' [current]' : ''}: ${when}, ${g.headCount} head · id ${g.id}`);
    if (g.ours.length) out.push(`- Ours: ${cowList(g.ours)}`);
    for (const o of g.owners) {
      const days = `drop-off ${o.droppedOffOn}${o.pickUpOn ? `, pick-up ${o.pickUpOn}` : ''}${o.pickedUpOn ? `, went home ${o.pickedUpOn}` : ''}`;
      const head = o.head ?? o.cows.length;
      const left = head - o.cows.length;
      const cows = o.cows.length ? `${cowList(o.cows)}${left > 0 ? `, ${left} not identified yet` : ''}` : 'not identified yet';
      out.push(`- ${o.owner} (${head} head, ${o.service}; ${days}): ${cows} · owner id ${o.ownerId}`);
    }
    if (!g.ours.length && !g.owners.length) out.push('- Nobody added yet.');
  }
  out.push('', 'Cows marked expected are coming but not on the place yet. Cows not identified yet are picked from the owner\'s herd on the group screen when they arrive.');
  const customers = data.customers || [];
  if (customers.length) out.push('', `Customers on file: ${customers.map((c) => `${c.name} (id ${c.id})`).join(', ')}`);
  return out.join('\n');
}

/**
 * The group a request means: by id, by name, or (said nothing) the next one
 * to start, else the one underway.
 */
export function pickGroup(groups, want, today) {
  const w = clip(want, 120).toLowerCase();
  if (w) {
    const hit = groups.filter((g) => g.id.toLowerCase() === w || g.name.toLowerCase() === w);
    const loose = hit.length ? hit : groups.filter((g) => g.name.toLowerCase().includes(w));
    if (loose.length === 1) return { group: loose[0] };
    if (!loose.length) return { error: `No open group matches "${want}". Open groups: ${groups.map((g) => g.name).join(', ') || 'none'}.` };
    return { error: `More than one group matches "${want}": ${loose.map((g) => g.name).join(', ')}. Say which.` };
  }
  if (!groups.length) return { error: 'There is no open breeding group. Start one with farm_new_group first.' };
  const next = groups.filter((g) => g.startsOn >= today).sort((a, b) => (a.startsOn < b.startsOn ? -1 : 1))[0];
  return { group: next || groups.find((g) => g.current) || groups[0] };
}

async function dryRun(ctx, path, body, timeoutMs) {
  const r = await ctx.fetchApp('galaxyfarm', path, { method: 'POST', body: { ...body, dryRun: true }, ...(timeoutMs ? { timeoutMs } : {}) });
  if (r.status !== 200) return { error: refusal(r) };
  return { out: r.body };
}

/** The draft for an owner and their cattle, from GalaxyFarm's dry run. */
export function ownerSummary(out) {
  const lines = [
    `Add to ${out.group.name}: ${out.owner.name}${out.owner.new ? ' (new customer)' : ''}`,
    `- ${out.dropOff.new ? 'Drop-off' : 'Adding to their drop-off of'} ${out.dropOff.droppedOffOn}${out.dropOff.pickUpOn ? `, pick-up ${out.dropOff.pickUpOn}` : ''}; ${out.dropOff.service}`,
  ];
  lines.push(out.headBefore === undefined || out.headBefore === out.headCount
    ? `- Bringing ${out.headCount} head`
    : `- Head count from ${out.headBefore} to ${out.headCount}`);
  if (out.added.length) lines.push(`- Back again from their herd (${out.added.length}): ${out.added.map((a) => a.tag).join(', ')}`);
  if (out.unmatched?.length) lines.push(`- Not in their herd yet: ${out.unmatched.join(', ')}. These are identified when they arrive.`);
  lines.push('- Which cattle they brought is picked on the group screen when they arrive.');
  return lines.join('\n');
}

function ownerBody(a) {
  const body = {};
  if (clip(a.owner_id, 40)) body.ownerId = clip(a.owner_id, 40);
  else body.ownerName = clip(a.owner, 120);
  if (clip(a.phone, 40)) body.phone = clip(a.phone, 40);
  const tags = listOf(a.tags).map((t) => clip(String(t), 40)).filter(Boolean);
  if (tags.length) body.tags = tags;
  if (a.head !== undefined) body.head = Number(a.head);
  for (const [k, v] of [['droppedOffOn', a.dropped_off_on], ['pickUpOn', a.pick_up_on]]) if (v) body[k] = v;
  if (a.service) body.service = a.service;
  if (typeof a.owner_pulls_cidrs === 'boolean') body.ownerPullsCidrs = a.owner_pulls_cidrs;
  if (clip(a.notes, 2000)) body.notes = clip(a.notes, 2000);
  return body;
}

const groupProp = { type: 'string', maxLength: 120, description: 'The group, by name or id from farm_groups. Leave out for the next group to start.' };


/* ------------------------------------------------------------------ tank */

/** The tank by bull, linked or not. */
export function tankText(data) {
  const bulls = data.bulls || [];
  if (!bulls.length) return 'Nothing in the semen tanks.';
  const out = [`${bulls.length} bull${bulls.length === 1 ? '' : 's'} listed (${data.linked} linked to a record, ${data.unlinked} not). Breeds in the tanks: ${(data.breeds || []).join(', ') || 'none recorded'}.`];
  for (const b of bulls) {
    const owners = [...new Set(b.lines.map((l) => l.owner).filter(Boolean))];
    const where = b.lines.map((l) => `${l.straws}${l.where ? ` in ${l.where}` : ''}`).join('; ');
    const link = b.linkedTo ? `linked to ${b.linkedTo.name}${b.linkedTo.regNumber ? ` (${b.linkedTo.regNumber})` : ''}${b.partlyLinked ? ', some lines not' : ''}` : 'not linked';
    out.push(`- ${b.sire}: ${b.straws} straw${b.straws === 1 ? '' : 's'} (${where})${b.breeds.length ? `, ${b.breeds.join('/')}` : ', breed not on the sheet'}${owners.length ? `, ${owners.join(' and ')}'s` : ''}; ${link}`);
  }
  return out.join('\n');
}

const CATALOG = { not_connected: 'The breed catalog is not connected, so only records on file were checked.', failed: 'The breed catalog did not answer, so only records on file were checked.', partial: 'The breed catalog was slow, so bulls marked "on file only" were checked against records on file alone. Ask again naming one of them to search the catalog for him.' };

/** Who each unlinked bull could be. */
export function tankMatchesText(data) {
  const out = [];
  if (CATALOG[data.catalog]) out.push(CATALOG[data.catalog]);
  if (!(data.bulls || []).length) out.push('No unlinked bulls to look up.');
  for (const b of data.bulls || []) {
    out.push(`${b.sire} (${b.straws} straws${b.breeds.length ? `, ${b.breeds.join('/')}` : ''})${b.catalogSearched === false && data.catalog === 'partial' ? ', on file only' : ''}:`);
    if (!b.matches.length) out.push('- No match in a breed we have.');
    for (const m of b.matches) {
      const who = m.source === 'on_file' ? `on file, id ${m.id}` : `catalog, ${m.association} ${m.regNumber}`;
      out.push(`- ${m.confidence}: ${m.name}${m.regNumber && m.source === 'on_file' ? ` (${m.regNumber})` : ''} [${who}]${m.breeds.length ? `, ${m.breeds.join('/')}` : ''}. ${m.reason}${m.tests.length ? ` Tests: ${m.tests.join(', ')}.` : ''}`);
    }
    if (b.otherBreeds.length) out.push(`- Left out, other breeds: ${b.otherBreeds.join('; ')}`);
  }
  if ((data.notLookedUp || []).length) out.push(`Not looked up yet (ask again with sire): ${data.notLookedUp.join(', ')}`);
  return out.join('\n');
}

/** The draft for linking a bull's straws, from GalaxyFarm's dry run. */
export function tankLinkSummary(o) {
  const straws = o.lines.reduce((n, l) => n + l.straws, 0);
  const lines = [`Link ${o.lines.length} straw line${o.lines.length === 1 ? '' : 's'} of ${o.sire} (${straws} straws) to ${o.bull.name}${o.bull.regNumber ? ` (${o.bull.regNumber})` : ''}.`];
  if (o.created.length) lines.push(`Bring across from the catalog: ${o.created.join(', ')}.`);
  if (o.reused.length) lines.push(`Already on file, reused: ${o.reused.join(', ')}.`);
  return lines.join('\n');
}

const groupActions = [
  {
    name: 'farm_groups',
    title: 'Farm breeding groups',
    description: "GalaxyFarm's open breeding groups (ZNT): when each starts, which owners are bringing which cattle, our own cows in it, with ids, plus the customers on file.",
    inputSchema: { type: 'object', properties: {} },
    async run(ctx) {
      return groupsText(await readGroups(ctx));
    },
  },
  {
    name: 'farm_animal',
    title: 'Look up an animal',
    description: "Look up ANY animal of the household by name, tag or id: our cows and bulls, customers' cattle, and the pets (cats, dogs, horses, chickens). Gives age and birth date, sex, status, owner, breed, tags, registrations, sire and dam, grandparents and calves. Use it first for any question about a named animal (\"Andromeda's sire\", \"how old is Athena\", \"Waller 52\"): names like these are the household's animals, never mythology or general knowledge.",
    inputSchema: {
      type: 'object',
      properties: { animal: { type: 'string', maxLength: 120, description: 'The animal as the farm calls her or him ("Andromeda", "Athena", "Waller 52") or the id.' } },
      required: ['animal'],
    },
    async run(ctx, args) {
      const animal = clip(args?.animal, 120);
      if (!animal) return 'Name the animal.';
      const r = await ctx.fetchApp('galaxyfarm', `/api/board/v1/animal?${new URLSearchParams({ animal }).toString()}`);
      if (r.status === 404 && r.body?.error === 'no_animal') return r.body.detail;
      if (r.status === 409) return `${r.body.detail}\n${(r.body.matches || []).map((m) => `- ${m.name} · id ${m.id}`).join('\n')}`;
      if (r.status !== 200) throw new Error(refusal(r));
      return animalText(r.body);
    },
  },
  {
    name: 'farm_sires',
    title: 'Which bulls for a cow',
    description: "Bulls to breed one cow to, screened the way GalaxyFarm's breeding desk does: carriers of any genetic defect and close relatives (half-siblings or closer) are blocked with the reason; untested bulls are flagged, below tested-clean ones; the owner's own straws come first for a customer's cow, then our tanks, then bulls on file. Read-only; plans are made on the breeding desk.",
    inputSchema: {
      type: 'object',
      properties: {
        cow: { type: 'string', maxLength: 120, description: 'The cow as the farm calls her ("Waller 52", "Cassiopeia") or her id.' },
        breed: { type: 'string', maxLength: 60, description: 'Only bulls of this breed (e.g. Maine-Anjou, Chianina, Angus).' },
      },
      required: ['cow'],
    },
    async run(ctx, args) {
      const cow = clip(args?.cow, 120);
      if (!cow) return 'Name the cow.';
      const q = new URLSearchParams({ cow });
      const breed = clip(args?.breed, 60);
      if (breed) q.set('breed', breed);
      const r = await ctx.fetchApp('galaxyfarm', `/api/board/v1/sires?${q.toString()}`);
      if (r.status === 404 && r.body?.error === 'no_cow') return r.body.detail;
      if (r.status === 409) return `${r.body.detail}\n${(r.body.matches || []).map((m) => `- ${m.name} · id ${m.id}`).join('\n')}`;
      if (r.status !== 200) throw new Error(refusal(r));
      return siresText(r.body);
    },
  },
  {
    name: 'farm_tank',
    title: 'The semen tanks',
    description: "GalaxyFarm's semen tanks by bull: straws, where they are, breed (from the sheet), whose they are, and which bull record each bull's straws are linked to, if any.",
    inputSchema: { type: 'object', properties: { unlinked_only: { type: 'boolean', description: 'Only bulls whose straws are not linked to a record.' } } },
    async run(ctx, args) {
      const r = await ctx.fetchApp('galaxyfarm', `/api/board/v1/tank${args?.unlinked_only ? '?unlinked=1' : ''}`);
      if (r.status !== 200) throw new Error(refusal(r));
      return tankText(r.body);
    },
  },
  {
    name: 'farm_tank_matches',
    title: 'Find records for tank bulls',
    description: "For bulls in the semen tanks whose straws aren't linked to a record: the farm's ancestor records and the cattle-graph breed catalog animals that could be him, by registration number first, then name, and only in the straw's breed (or a breed we have in the tanks). Each with how sure (certain, likely, possible) and why. Then link with farm_tank_link.",
    inputSchema: { type: 'object', properties: { sire: { type: 'string', maxLength: 160, description: 'Only this bull (the straw name, or part of it).' } } },
    async run(ctx, args) {
      const sire = clip(args?.sire, 160);
      const r = await ctx.fetchApp('galaxyfarm', `/api/board/v1/tank/matches${sire ? `?sire=${encodeURIComponent(sire)}` : ''}`, { timeoutMs: 20000 });
      if (r.status !== 200) throw new Error(refusal(r));
      return tankMatchesText(r.body);
    },
  },
  {
    name: 'farm_tank_link',
    title: "Link a bull's straws to his record",
    description: "Draft linking every straw line of one bull to his record: a record on file (id from farm_tank_matches), or a catalog animal (association and reg_number), which brings him and his pedigree across into GalaxyFarm first. Show the person the match and its confidence before they say yes.",
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        sire: { type: 'string', maxLength: 160, description: 'The straw name, as farm_tank lists it.' },
        id: { type: 'string', maxLength: 40, description: 'A record on file, from farm_tank_matches.' },
        association: { type: 'string', maxLength: 40, description: 'For a catalog animal: its association (e.g. Maine-Anjou).' },
        reg_number: { type: 'string', maxLength: 60, description: 'For a catalog animal: its registration number.' },
        merge_suggested: { type: 'boolean', description: 'Reuse pedigree records that only look like ones on file (same name and birthday). Off unless the person agrees.' },
      },
      required: ['sire'],
    },
    async prepare(ctx, a) {
      const sire = clip(a.sire, 160);
      if (!sire) return { error: 'Name the bull, as farm_tank lists him.' };
      const id = clip(a.id, 40);
      const association = clip(a.association, 40);
      const regNumber = clip(a.reg_number, 60);
      if (!id === !(association && regNumber)) return { error: 'Give either id (a record on file) or association and reg_number (a catalog animal).' };
      const body = { sire, ...(id ? { id } : { association, regNumber }), ...(a.merge_suggested === true ? { mergeSuggested: true } : {}) };
      const dry = await dryRun(ctx, '/api/board/v1/tank/link', body, 20000);
      if (dry.error) return dry;
      const o = dry.out;
      if (!o.lines.length) return { error: `All of ${o.sire}'s straws are linked to another record: ${o.linkedElsewhere.join(', ')}.` };
      const warnings = [];
      if (o.linkedElsewhere.length) warnings.push(`Linked to another record already, left alone: ${o.linkedElsewhere.join(', ')}.`);
      if (o.suggested.length) warnings.push(`These look like records on file but will be made new unless merge_suggested is set: ${o.suggested.join('; ')}.`);
      return { plan: { kind: 'farm-write', path: '/api/board/v1/tank/link', body, at: ctx.now(), what: 'tank', timeoutMs: 20000 }, summary: tankLinkSummary(o), warnings };
    },
  },
  {
    name: 'farm_group_add_owner',
    title: 'Add an owner and cattle to a breeding group',
    description: "Draft adding who is coming in a breeding group: an owner (a customer on file by owner_id, or by name; a new customer is made if nobody matches) and how many head they're bringing. No cows are made: when they arrive, which cattle they brought is picked on the group screen. Tags of cows already in their herd can be given, and those are put on as expected. head is their total in the group, so for an owner already in it, send their new total.",
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        group: groupProp,
        owner: { type: 'string', maxLength: 120, description: "The owner's name, as on file or new." },
        owner_id: { type: 'string', maxLength: 40, description: 'A customer id from farm_groups, instead of owner.' },
        phone: { type: 'string', maxLength: 40, description: 'For a new customer, or to tell two of the same name apart.' },
        tags: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 200, description: 'Ear tags of cows already in their herd that are coming back, if known.' },
        head: { type: 'integer', minimum: 0, maximum: 200, description: 'How many head they are bringing to this group in all.' },
        dropped_off_on: { type: 'string', description: 'YYYY-MM-DD. Defaults to the group start day.' },
        pick_up_on: { type: 'string', description: 'YYYY-MM-DD, if they said.' },
        service: { type: 'string', enum: Object.keys(SERVICES), description: 'full: the farm does everything (default). own_cidr: they put CIDRs in. own_cidr_lutalyse: they do CIDRs and Lutalyse.' },
        owner_pulls_cidrs: { type: 'boolean', description: 'With own_cidr: they pull the CIDRs too.' },
        notes: { type: 'string', maxLength: 2000 },
      },
    },
    async prepare(ctx, a) {
      if (!clip(a.owner, 120) && !clip(a.owner_id, 40)) return { error: 'Say whose cattle they are (owner or owner_id).' };
      if (!listOf(a.tags).length && !(Number(a.head) > 0)) return { error: 'Say how many head they are bringing.' };
      for (const d of [a.dropped_off_on, a.pick_up_on]) if (d !== undefined && !isDate(d)) return { error: 'Give days as YYYY-MM-DD.' };
      const data = await readGroups(ctx);
      const pick = pickGroup(data.groups || [], a.group, todayIn(ctx.tz, ctx.now()));
      if (pick.error) return pick;
      const path = `/api/board/v1/groups/${encodeURIComponent(pick.group.id)}/owners`;
      const body = ownerBody(a);
      const dry = await dryRun(ctx, path, body);
      if (dry.error) return dry;
      if (!dry.out.dropOff.new && !dry.out.added.length && dry.out.headBefore === dry.out.headCount) return { error: `Nothing to change: ${dry.out.owner.name} already has ${dry.out.headCount} head in ${dry.out.group.name}.` };
      const warnings = [];
      if (dry.out.already.length) warnings.push(`Already in the group, left as is: ${dry.out.already.join(', ')}.`);
      if (dry.out.owner.new) warnings.push(`Nobody called ${dry.out.owner.name} is on file, so a new customer is made. If they are on file under another name, use their owner_id from farm_groups.`);
      return {
        plan: { kind: 'farm-write', path, body, at: ctx.now(), what: 'owner' },
        summary: ownerSummary(dry.out),
        warnings,
      };
    },
  },
  {
    name: 'farm_new_group',
    title: 'Start a breeding group',
    description: 'Draft starting a new breeding group in GalaxyFarm. starts_on is day 0, the day the CIDRs go in.',
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', maxLength: 120, description: 'Like "February Group".' },
        starts_on: { type: 'string', description: 'YYYY-MM-DD: CIDRs in.' },
        notes: { type: 'string', maxLength: 2000 },
      },
      required: ['name', 'starts_on'],
    },
    async prepare(ctx, a) {
      if (!clip(a.name, 120)) return { error: 'Name the group.' };
      if (!isDate(a.starts_on)) return { error: 'starts_on is YYYY-MM-DD.' };
      const body = { name: clip(a.name, 120), startsOn: a.starts_on, ...(clip(a.notes, 2000) ? { notes: clip(a.notes, 2000) } : {}) };
      const dry = await dryRun(ctx, '/api/board/v1/groups', body);
      if (dry.error) return dry;
      return {
        plan: { kind: 'farm-write', path: '/api/board/v1/groups', body, at: ctx.now(), what: 'group' },
        summary: `Start the breeding group "${body.name}": CIDRs in ${body.startsOn}, CIDRs out and Lutalyse a week later, breeding on heat days 9 to 11.`,
        warnings: [],
      };
    },
  },
  {
    name: 'farm_group_add_our_cows',
    title: 'Put our own cows in a breeding group',
    description: "Draft putting some of the farm's own cows in a breeding group, by ear tag (or name).",
    write: true,
    inputSchema: {
      type: 'object',
      properties: { group: groupProp, tags: { type: 'array', items: { type: 'string', maxLength: 40 }, minItems: 1, maxItems: 200 } },
      required: ['tags'],
    },
    async prepare(ctx, a) {
      const tags = listOf(a.tags).map((t) => clip(String(t), 40)).filter(Boolean);
      if (!tags.length) return { error: 'Give the tags of the cows to put in.' };
      const data = await readGroups(ctx);
      const pick = pickGroup(data.groups || [], a.group, todayIn(ctx.tz, ctx.now()));
      if (pick.error) return pick;
      const path = `/api/board/v1/groups/${encodeURIComponent(pick.group.id)}/cows`;
      const dry = await dryRun(ctx, path, { tags });
      if (dry.error) return dry;
      const o = dry.out;
      if (!o.added.length) return { error: `Nothing to add.${o.already.length ? ` Already in ${o.group.name}: ${o.already.join(', ')}.` : ''}${o.unknown.length ? ` No cow of ours tagged: ${o.unknown.join(', ')}.` : ''}` };
      const warnings = [];
      if (o.unknown.length) warnings.push(`No cow of ours tagged ${o.unknown.join(', ')}; left out.`);
      if (o.already.length) warnings.push(`Already in the group: ${o.already.join(', ')}.`);
      if (o.elsewhere.length) warnings.push(`Also in another open group: ${o.elsewhere.join(', ')}.`);
      return { plan: { kind: 'farm-write', path, body: { tags }, at: ctx.now(), what: 'ours' }, summary: `Put in ${o.group.name}: ${o.added.join(', ')}.`, warnings };
    },
  },
  {
    name: 'farm_log_breeding',
    title: 'Log heats or breedings',
    description: 'Draft logging heats seen, or cows bred (AI), for cows in the breeding group being worked now, by ear tag. The planned bull is used for a breeding.',
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['heat', 'bred'] },
        tags: { type: 'array', items: { type: 'string', maxLength: 40 }, minItems: 1, maxItems: 200 },
        when: { type: 'string', description: 'YYYY-MM-DDTHH:mm, farm time. Leave out for now.' },
        standing: { type: 'boolean', default: true, description: 'Heat: seen standing (true) or only a rubbed patch (false).' },
        note: { type: 'string', maxLength: 500 },
      },
      required: ['kind', 'tags'],
    },
    async prepare(ctx, a) {
      if (a.kind !== 'heat' && a.kind !== 'bred') return { error: 'kind is heat or bred.' };
      const tags = listOf(a.tags).map((t) => clip(String(t), 40)).filter(Boolean);
      if (!tags.length) return { error: 'Give the cows’ tags.' };
      if (a.when !== undefined && !isLocalDateTime(a.when)) return { error: 'when is YYYY-MM-DDTHH:mm in farm time.' };
      const when = new Date(a.when ? zonedInstant(a.when.slice(0, 10), a.when.slice(11), ctx.tz) : ctx.now()).toISOString();
      const body = { kind: a.kind, tags, when, ...(a.kind === 'heat' ? { standing: a.standing !== false } : {}), ...(clip(a.note, 500) ? { note: clip(a.note, 500) } : {}) };
      const dry = await dryRun(ctx, '/api/board/v1/breeding', body);
      if (dry.error) return dry;
      const o = dry.out;
      if (!o.logged.length) return { error: `Nothing to log.${o.skipped.length ? ` Skipped: ${o.skipped.join(', ')}.` : ''}${o.unknown.length ? ` Not in ${o.group}: ${o.unknown.join(', ')}.` : ''}` };
      const warnings = [];
      if (o.unknown.length) warnings.push(`Not in ${o.group}: ${o.unknown.join(', ')}; left out.`);
      if (o.skipped.length) warnings.push(`Skipped: ${o.skipped.join(', ')}.`);
      const at = a.when ? a.when.replace('T', ' ') : 'now';
      const what = a.kind === 'heat' ? `${body.standing ? 'Standing heat' : 'Heat patch rubbed'} at ${at}` : `Bred (AI) at ${at}`;
      return { plan: { kind: 'farm-write', path: '/api/board/v1/breeding', body, at: ctx.now(), what: a.kind }, summary: `${o.group}: ${what} for ${o.logged.join(', ')}.`, warnings };
    },
  },
];


/* ------------------------------------------------------------------ managing chores */

/*
 * The chores themselves, through the board API's chore-list routes
 * (GalaxyFarm apps/web/lib/board-chores.ts): repeating chores and one-off
 * chores, added, changed, rescheduled, assigned, paused and deleted, as the
 * Chores page does. Owners and members only. Feeding is not a chore here: the
 * feeding rounds come from the feeding plans and change on the Feed page.
 */

const PARTS = ['morning', 'midday', 'evening', 'night'];
const WEATHER = ['freeze_tonight', 'frost_tonight', 'freezing_today', 'rain_coming', 'wind_coming', 'heat_today'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

async function readChoreList(ctx) {
  const r = await ctx.fetchApp('galaxyfarm', '/api/board/v1/chore-list');
  if (r.status === 404) throw new Error("GalaxyFarm doesn't let Hive manage chores yet");
  if (r.status !== 200) throw new Error(refusal(r));
  return r.body || { repeating: [], oneOff: [], people: [], zones: [] };
}

const part = (p) => (p ? ` ${p}` : '');

function oneOffLine(c) {
  const bits = [`due ${c.dueOn}${part(c.timeOfDay)}`];
  if (c.zone) bits.push(c.zone);
  if (c.assignedTo) bits.push(`for ${c.assignedTo.name}`);
  if (c.done) bits.push('done');
  return `${c.title}${c.detail ? ` (${c.detail})` : ''}: ${bits.join(', ')}`;
}

function repeatingLine(c) {
  const bits = [c.when];
  if (c.timeOfDay) bits.push(c.timeOfDay);
  if (c.weather) bits.push(`only ${c.weather.replace(/_/g, ' ')}`);
  if (c.zone) bits.push(c.zone);
  if (!c.active) bits.push('PAUSED');
  return `${c.title}${c.detail ? ` (${c.detail})` : ''}: ${bits.join(', ')}`;
}

/** The farm's chores to manage: repeating ones, one-offs, and who and where. */
export function choreListText(data) {
  const out = [];
  const rep = data.repeating || [];
  const one = data.oneOff || [];
  out.push(rep.length ? `Repeating chores (${rep.length}):` : 'No repeating chores.');
  for (const c of rep) out.push(`- ${repeatingLine(c)} · id ${c.id}`);
  out.push('', one.length ? `One-off chores (today is ${data.date}):` : 'No one-off chores to do.');
  for (const c of one) out.push(`- ${oneOffLine(c)} · id ${c.id}`);
  if ((data.people || []).length) out.push('', `People a one-off chore can be given to: ${data.people.map((p) => `${p.name} (${p.role})`).join(', ')}`);
  if ((data.zones || []).length) out.push(`Places: ${data.zones.map((z) => z.name).join(', ')}`);
  out.push('', 'Feeding is not listed: the feeding rounds come from the feeding plans and are changed on the Feed page in GalaxyFarm.');
  return out.join('\n');
}

const choreRefusal = (r) => (r.status === 404 ? "That chore isn't on the farm's list any more. Read farm_chore_list again." : refusal(r));

async function choreDryRun(ctx, path, body) {
  const r = await ctx.fetchApp('galaxyfarm', path, { method: 'POST', body: { ...body, dryRun: true } });
  if (r.status !== 200) return { error: choreRefusal(r) };
  return { out: r.body };
}

/** One chore as the person will read it in a draft. */
function choreLine(o) {
  return o.kind === 'repeating' ? repeatingLine(o.chore) : oneOffLine(o.chore);
}

/** "" clears a field in a change; GalaxyFarm takes null for that. */
const orClear = (v, max) => (v === '' ? null : clip(v, max));

/** Weekdays as numbers (0 is Sunday), names ("Mon", "thursday") turned into them. */
export function dayNumbers(days) {
  return listOf(days).map((d) => {
    if (typeof d !== 'string' || /^\d+$/.test(d.trim())) return Number(d);
    const i = WEEKDAYS.findIndex((w) => w.toLowerCase().startsWith(d.trim().toLowerCase().slice(0, 3)));
    return i < 0 ? d : i;
  });
}

const choreFields = {
  title: { type: 'string', maxLength: 120 },
  detail: { type: 'string', maxLength: 2000, description: 'A line of detail under the title.' },
  time_of_day: { type: 'string', enum: PARTS, description: 'The part of the day it is due by (morning by 11, midday by 2, evening by 8, night by the end of the day). Leave out for any time.' },
  place: { type: 'string', maxLength: 120, description: 'Where, a pen or barn by name (farm_chore_list lists the places).' },
};

const choreActions = [
  {
    name: 'farm_chore_list',
    title: 'Farm chores to manage',
    description: "GalaxyFarm's chores as the Chores page keeps them: the repeating chores (what days, part of the day, where, paused or not) and the one-off chores still to do, with ids for changing them, plus the people a chore can be given to and the places. farm_chores is today's board instead.",
    inputSchema: { type: 'object', properties: {} },
    async run(ctx) {
      return choreListText(await readChoreList(ctx));
    },
  },
  {
    name: 'farm_add_chore',
    title: 'Add a farm chore',
    description: "Draft adding a chore to GalaxyFarm. A one-off chore has a day (today if not said) and can be given to someone; a repeating chore repeats daily, weekly (on weekdays) or monthly (on days of the month) and can wait for the weather. It shows on the chore lists as its own line, never inside a feeding round. Feedings are not added here: they come from the feeding plans on the Feed page.",
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        ...choreFields,
        due_on: { type: 'string', description: 'One-off: YYYY-MM-DD. Defaults to today.' },
        assign_to: { type: 'string', maxLength: 120, description: 'One-off: who it is for, by name (farm_chore_list lists the people).' },
        repeat: { type: 'string', enum: ['daily', 'weekly', 'monthly'], description: 'Makes it a repeating chore. Leave out for a one-off.' },
        days: { type: 'array', items: { type: 'string', maxLength: 12 }, maxItems: 31, description: 'Weekly: weekdays by name ("Mon", "Thursday") or 0 (Sunday) to 6. Monthly: days of the month, "1" to "31".' },
        weather: { type: 'string', enum: WEATHER, description: 'Repeating: only on days the forecast shows this.' },
      },
      required: ['title'],
    },
    async prepare(ctx, a) {
      const title = clip(a.title, 120);
      if (!title) return { error: 'Give the chore a title.' };
      if (a.due_on !== undefined && !isDate(a.due_on)) return { error: 'due_on is YYYY-MM-DD.' };
      const body = { title };
      if (clip(a.detail, 2000)) body.detail = clip(a.detail, 2000);
      if (a.repeat) body.repeat = a.repeat;
      if (a.days !== undefined) body.days = dayNumbers(a.days);
      if (a.due_on) body.dueOn = a.due_on;
      if (a.time_of_day) body.timeOfDay = a.time_of_day;
      if (a.weather) body.weather = a.weather;
      if (clip(a.place, 120)) body.zone = clip(a.place, 120);
      if (clip(a.assign_to, 120)) body.assignee = clip(a.assign_to, 120);
      const dry = await choreDryRun(ctx, '/api/board/v1/chore-list', body);
      if (dry.error) return dry;
      return {
        plan: { kind: 'farm-write', path: '/api/board/v1/chore-list', body, at: ctx.now(), what: 'chore-add' },
        summary: `Add a ${dry.out.kind === 'repeating' ? 'repeating' : 'one-off'} chore to GalaxyFarm:\n- ${choreLine(dry.out)}`,
        warnings: [],
      };
    },
  },
  {
    name: 'farm_change_chore',
    title: 'Change a farm chore',
    description: "Draft changing one GalaxyFarm chore by its id from farm_chore_list: rename it, change its detail or place, reschedule it (a one-off's day or part of the day; a repeating chore's days, part of the day or weather), give a one-off chore to someone or take it off them, or pause or restart a repeating chore. Leave out what stays the same; send \"\" to clear detail, time_of_day, place, weather or assign_to. To delete, use farm_delete_chores.",
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', maxLength: 40, description: 'The chore id from farm_chore_list.' },
        title: choreFields.title,
        detail: { type: 'string', maxLength: 2000, description: '"" clears it.' },
        time_of_day: { type: 'string', enum: [...PARTS, ''], description: 'The part of the day it is due by; "" for any time.' },
        place: { type: 'string', maxLength: 120, description: 'A pen or barn by name; "" clears it.' },
        due_on: { type: 'string', description: 'One-off: move it to this day, YYYY-MM-DD.' },
        assign_to: { type: 'string', maxLength: 120, description: 'One-off: who it is for, by name; "" for nobody.' },
        repeat: { type: 'string', enum: ['daily', 'weekly', 'monthly'], description: 'Repeating: how it repeats.' },
        days: { type: 'array', items: { type: 'string', maxLength: 12 }, maxItems: 31, description: 'Repeating: weekdays by name or 0 (Sunday) to 6 for weekly; days of the month "1" to "31" for monthly.' },
        weather: { type: 'string', enum: [...WEATHER, ''], description: 'Repeating: only on days the forecast shows this; "" for any weather.' },
        active: { type: 'boolean', description: 'Repeating: false pauses it, true starts it again.' },
      },
      required: ['id'],
    },
    async prepare(ctx, a) {
      const id = clip(a.id, 40);
      if (!/^[0-9A-Za-z]{26}$/.test(id)) return { error: 'Give the chore id from farm_chore_list.' };
      if (a.due_on !== undefined && !isDate(a.due_on)) return { error: 'due_on is YYYY-MM-DD.' };
      const body = {};
      if (a.title !== undefined) body.title = clip(a.title, 120);
      if (a.detail !== undefined) body.detail = orClear(a.detail, 2000);
      if (a.time_of_day !== undefined) body.timeOfDay = orClear(a.time_of_day, 20);
      if (a.place !== undefined) body.zone = orClear(a.place, 120);
      if (a.due_on !== undefined) body.dueOn = a.due_on;
      if (a.assign_to !== undefined) body.assignee = orClear(a.assign_to, 120);
      if (a.repeat !== undefined) body.repeat = a.repeat;
      if (a.days !== undefined) body.days = dayNumbers(a.days);
      if (a.weather !== undefined) body.weather = orClear(a.weather, 40);
      if (typeof a.active === 'boolean') body.active = a.active;
      if (!Object.keys(body).length) return { error: 'Say what to change.' };
      const path = `/api/board/v1/chore-list/${encodeURIComponent(id.toUpperCase())}`;
      const dry = await choreDryRun(ctx, path, body);
      if (dry.error) return dry;
      return {
        plan: { kind: 'farm-write', path, body, at: ctx.now(), what: 'chore-change' },
        summary: `Change this GalaxyFarm chore (${dry.out.changed.join(', ')}). It will read:\n- ${choreLine(dry.out)}`,
        warnings: [],
      };
    },
  },
  {
    name: 'farm_delete_chores',
    title: 'Delete farm chores',
    description: "Draft deleting GalaxyFarm chores by id from farm_chore_list. Deleting a repeating chore stops it coming round; the chores it already put on past days stay as they were. To stop one for a while, pause it with farm_change_chore (active false) instead.",
    write: true,
    inputSchema: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'string', maxLength: 40 }, minItems: 1, maxItems: 40 } },
      required: ['ids'],
    },
    async prepare(ctx, a) {
      const ids = [...new Set(listOf(a.ids).map((i) => clip(String(i), 40).toUpperCase()))];
      if (!ids.length || ids.some((i) => !/^[0-9A-Z]{26}$/.test(i))) return { error: 'Give the chore ids from farm_chore_list.' };
      const items = [];
      for (const id of ids) {
        const path = `/api/board/v1/chore-list/${encodeURIComponent(id)}`;
        const dry = await choreDryRun(ctx, path, { remove: true });
        if (dry.error) return { error: `${id}: ${dry.error}` };
        items.push({ path, title: dry.out.chore.title, repeating: dry.out.kind === 'repeating' });
      }
      const warnings = items.some((i) => i.repeating) ? ['A deleted repeating chore stops coming round; the ones already done on past days stay. Pausing it keeps it for later.'] : [];
      return {
        plan: { kind: 'farm-write', what: 'chore-delete', items, at: ctx.now() },
        summary: `Delete from GalaxyFarm:\n${items.map((i) => `- ${i.title}${i.repeating ? ' (repeating)' : ''}`).join('\n')}`,
        warnings,
      };
    },
  },
];

/** Save a farm group write: the drafted body again, keyed by the draft. */
export async function commitFarmWrite(ctx, plan, key) {
  if (plan.what === 'chore-delete') {
    const gone = [];
    for (const it of plan.items) {
      const r = await ctx.fetchApp('galaxyfarm', it.path, { method: 'POST', body: { remove: true } });
      // Already gone (a retried confirm) is what was asked for.
      if (r.status !== 200 && r.status !== 404) throw new Error(`Stopped at "${it.title}": ${refusal(r)}${gone.length ? `. Deleted before it: ${gone.join(', ')}` : ''}`);
      gone.push(it.title);
    }
    return `Deleted from GalaxyFarm: ${gone.join(', ')}.`;
  }
  // A change sends no key: it is the same change however often it is sent.
  const body = plan.what === 'chore-change' ? plan.body : { ...plan.body, key, at: plan.at };
  const r = await ctx.fetchApp('galaxyfarm', plan.path, { method: 'POST', body, ...(plan.timeoutMs ? { timeoutMs: plan.timeoutMs } : {}) });
  if (r.status !== 200) throw new Error(plan.what?.startsWith('chore-') ? choreRefusal(r) : refusal(r));
  const o = r.body || {};
  if (plan.what === 'chore-add') return `${o.saved ? 'Added' : 'Already added'} to GalaxyFarm: ${choreLine(o)}.`;
  if (plan.what === 'chore-change') return o.saved ? `Changed in GalaxyFarm: ${choreLine(o)}.` : `Already that way in GalaxyFarm: ${choreLine(o)}.`;
  if (plan.what === 'owner') {
    return o.saved ? `${o.owner.name} is bringing ${o.headCount} head to ${o.group.name}${o.added.length ? `, with ${o.added.map((x) => x.tag).join(', ')} back again` : ''}. Pick which cattle came on the group screen when they arrive.` : `Already saved: ${o.owner?.name} has ${o.headCount} head in ${o.group?.name}.`;
  }
  if (plan.what === 'group') return `${o.saved ? 'Started' : 'Already started'} ${o.group.name}, CIDRs in ${o.group.startsOn}.`;
  if (plan.what === 'tank') return o.saved ? `Linked ${o.lines.length} straw line${o.lines.length === 1 ? '' : 's'} of ${o.sire} to ${o.bull.name}${o.created.length ? `, and brought ${o.created.length} record${o.created.length === 1 ? '' : 's'} across from the catalog` : ''}.` : `Already linked: ${o.sire} to ${o.bull?.name}.`;
  if (plan.what === 'ours') return o.saved ? `Put in ${o.group.name}: ${o.added.join(', ')}.` : `Already in ${o.group.name}.`;
  return o.saved ? `Logged ${plan.what === 'heat' ? 'heat' : 'bred'} for ${o.logged.join(', ')} in ${o.group}.` : `Nothing new to log${o.skipped?.length ? `: ${o.skipped.join(', ')}` : ''}.`;
}

export const actions = [
  {
    name: 'farm_chores',
    title: "Today's farm chores",
    description: "GalaxyFarm's chore board for today, by time of day, with what's done and ids for ticking them off.",
    inputSchema: { type: 'object', properties: {} },
    async run(ctx) {
      return choresText(await board(ctx));
    },
  },
  {
    name: 'farm_tick_chores',
    title: 'Tick farm chores done',
    description: "Draft ticking today's chores done on GalaxyFarm's board (or back to not done). Ids from farm_chores.",
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string', maxLength: 200 }, minItems: 1, maxItems: 40 },
        done: { type: 'boolean', default: true },
      },
      required: ['ids'],
    },
    async prepare(ctx, a) {
      const chores = await board(ctx);
      const byId = new Map(chores.map((c) => [c.id, c]));
      const ids = [...new Set(listOf(a.ids))];
      const missing = ids.filter((id) => !byId.has(id));
      if (missing.length) return { error: `Not on today's board: ${missing.join(', ')}. Read farm_chores again for the ids.` };
      const done = a.done !== false;
      const items = ids.map((id) => ({ id, title: byId.get(id).title }));
      const already = items.filter((i) => Boolean(byId.get(i.id).done) === done);
      return {
        plan: { kind: 'chores', done, items, label: `${items.length} chore${items.length > 1 ? 's' : ''}` },
        summary: `${done ? 'Tick done' : 'Mark not done'} on the farm board:\n${items.map((i) => `- ${i.title}`).join('\n')}`,
        warnings: already.length ? [`Already ${done ? 'done' : 'not done'}: ${already.map((i) => i.title).join(', ')}.`] : [],
      };
    },
  },
  ...choreActions,
  ...groupActions,
];

export async function commitFarm(ctx, plan) {
  const done = [];
  for (const it of plan.items) {
    const r = await ctx.fetchApp('galaxyfarm', `/api/board/v1/chores/${encodeURIComponent(it.id)}`, { method: 'POST', body: { done: plan.done } });
    if (r.status !== 200) {
      const why = r.status === 404 ? "it's no longer on today's board" : r.body?.detail || r.body?.error || r.status;
      throw new Error(`Stopped at "${it.title}": ${why}${done.length ? `. Done before it: ${done.join(', ')}` : ''}`);
    }
    done.push(it.title);
  }
  return `${plan.done ? 'Ticked done' : 'Marked not done'}: ${done.join(', ')}.`;
}
