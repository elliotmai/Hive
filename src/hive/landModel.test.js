import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PRESETS, checkPlaces, cleanCriteria, missNote, splitPlaces, stateOf, driveField, estimateDrive, evaluate, headline, miles, money, questions, rank, sayCriterion } from './landModel.js';

const expect = (v) => ({
  toBe: (x) => assert.equal(v, x), toEqual: (x) => assert.deepEqual(v, x), toHaveLength: (n) => assert.equal(v.length, n),
  toContain: (x) => assert.ok(v.includes(x)), toBeGreaterThan: (n) => assert.ok(v > n), toBeLessThan: (n) => assert.ok(v < n),
});
const cattle = PRESETS.find((p) => p.id === 'cattle-hay').criteria;
const good = { id: 'a', acres: 62, barns: 2, condition: 3, field_acres: 30, neighbors: 2, hoa: false, restricted: false, has_water: true, fenced: false, flood: false, price: 450000, status: 'new', drive: {}, created_at: '2026-12-01' };

describe('evaluate', () => {
  it('fits when every must is met', () => {
    const e = evaluate(good, cattle);
    expect(e.fit).toBe(true);
    expect(e.mustMiss).toHaveLength(0);
    expect(e.score).toBeGreaterThan(80);
  });
  it('does not fit when a must is missed, and says which', () => {
    const e = evaluate({ ...good, acres: 12 }, cattle);
    expect(e.fit).toBe(false);
    expect(e.mustMiss.map((r) => r.field)).toEqual(['acres']);
  });
  it('treats unknown as a question, not a miss', () => {
    const e = evaluate({ ...good, barns: null }, cattle);
    expect(e.fit).toBe(true);
    expect(e.maybe).toBe(true);
    expect(questions(e)).toContain('Barns?');
  });
  it('a falling-apart house fails the condition must', () => {
    expect(evaluate({ ...good, condition: 1 }, cattle).fit).toBe(false);
  });
  it('reads drive minutes from an anchor', () => {
    const id = '11111111-1111-1111-1111-111111111111';
    const c = [{ field: driveField(id), op: 'max', value: 45, weight: 'must' }];
    expect(evaluate({ ...good, drive: { [id]: { minutes: 30 } } }, c).fit).toBe(true);
    expect(evaluate({ ...good, drive: { [id]: { minutes: 60 } } }, c).fit).toBe(false);
    expect(evaluate(good, c).maybe).toBe(true);
  });
  it('derives price per acre', () => {
    const c = [{ field: 'per_acre', op: 'max', value: 8000, weight: 'important' }];
    expect(evaluate({ ...good, price: 400000, acres: 50 }, c).rows[0].state).toBe('met');
  });
  it('with no rules, everything fits', () => { expect(evaluate(good, []).fit).toBe(true); });
});

describe('rank', () => {
  it('puts fits first, hides passed, ranks by score', () => {
    const list = [
      { ...good, id: 'miss', acres: 5 },
      { ...good, id: 'best' },
      { ...good, id: 'ok', fenced: null, has_water: false },
      { ...good, id: 'gone', status: 'passed' },
    ];
    expect(rank(list, cattle).map((r) => r.listing.id)).toEqual(['best', 'ok', 'miss']);
    expect(rank(list, cattle, { status: 'passed' }).map((r) => r.listing.id)).toEqual(['gone']);
  });
});

describe('words and numbers', () => {
  it('says criteria plainly', () => {
    expect(sayCriterion({ field: 'acres', op: 'min', value: 40 })).toBe('Land at least 40 acres');
    expect(sayCriterion({ field: 'hoa', op: 'no' })).toBe('No HOA');
    expect(sayCriterion({ field: 'condition', op: 'min', value: 3 })).toBe('House condition at least “Fixer upper”');
  });
  it('formats money', () => {
    expect(money(450000)).toBe('$450k');
    expect(money(1250000)).toBe('$1.25M');
    expect(money(8500)).toBe('$8,500');
    expect(money(null)).toBe('');
  });
  it('shows a short headline', () => { expect(headline(good)).toEqual(['62 acres', '$450k', '2 barns']); });
});

describe('distance', () => {
  it('measures miles and estimates a road time', () => {
    const a = { lat: 36.15, lng: -95.99 }, b = { lat: 36.15, lng: -95.49 };
    expect(Math.round(miles(a, b))).toBe(28);
    const d = estimateDrive(a, b);
    expect(d.how).toBe('estimate');
    expect(d.minutes).toBeGreaterThan(30);
    expect(d.minutes).toBeLessThan(60);
  });
});

describe('cleanCriteria', () => {
  it('keeps good rules and drops junk', () => {
    const out = cleanCriteria([
      { field: 'acres', op: 'min', value: '40', weight: 'must' },
      { field: 'nonsense', op: 'min', value: 1 },
      { field: 'acres', op: 'min', value: 'many' },
      { field: 'hoa', op: 'no', weight: 'weird' },
      { field: 'drive:not-an-id', op: 'max', value: 30 },
      null,
    ]);
    expect(out).toEqual([{ field: 'acres', op: 'min', value: 40, weight: 'must' }, { field: 'hoa', op: 'no', weight: 'important' }]);
  });
  it('only keeps anchors that exist', () => {
    const id = '22222222-2222-2222-2222-222222222222';
    expect(cleanCriteria([{ field: driveField(id), op: 'max', value: 30 }], [])).toEqual([]);
    expect(cleanCriteria([{ field: driveField(id), op: 'max', value: 30 }], [id])).toHaveLength(1);
  });
});

describe('unknowns', () => {
  it('a mostly unknown place cannot claim a perfect match', () => {
    const e = evaluate({ id: 'x', acres: 55, status: 'new', drive: {} }, cattle);
    expect(e.fit).toBe(true);
    expect(e.score).toBeLessThan(60);
    expect(evaluate(good, cattle).score).toBeGreaterThan(e.score);
  });
  it('rows keep the rule value apart from the listing value', () => {
    const r = evaluate({ ...good, acres: 12 }, cattle).rows[0];
    expect(r.value).toBe(40);
    expect(r.actual).toBe(12);
  });
});

it('says one barn, not one barns', () => {
  expect(sayCriterion({ field: 'barns', op: 'min', value: 1 })).toBe('Barns at least 1 barn');
  expect(sayCriterion({ field: 'barns', op: 'min', value: 2 })).toBe('Barns at least 2 barns');
});

describe('location rules', () => {
  const tx = { address: '12 Ranch Rd, Hico, TX 76457', county: 'Hamilton County', state: 'TX', title: 'Hico ranch' };
  const al = { address: '45 Pine St, Dothan, AL 36301', county: '', state: '', title: 'Brick home' };
  const none = { address: '', county: '', state: '', title: '' };
  it('reads the state from the field or the end of the address', () => {
    expect(stateOf(tx)).toBe('TX');
    expect(stateOf(al)).toBe('AL');
    expect(stateOf({ state: 'Montana' })).toBe('MT');
    expect(stateOf(none)).toBe(null);
  });
  it('fits when it is in any one of the places', () => {
    expect(checkPlaces(tx, ['Montana', 'Texas']).state).toBe('met');
    expect(checkPlaces(tx, ['tx']).state).toBe('met');
    expect(checkPlaces(tx, ['Hamilton County']).state).toBe('met');
    expect(checkPlaces(tx, ['Hico, TX']).state).toBe('met');
    expect(checkPlaces(al, ['Dothan, AL']).state).toBe('met');
  });
  it('misses when it is in none of them, and does not mix up short words', () => {
    expect(checkPlaces(tx, ['Montana', 'Idaho']).state).toBe('miss');
    expect(checkPlaces(tx, ['Bosque County']).state).toBe('miss');
    expect(checkPlaces(al, ['Dothan, GA']).state).toBe('miss');
    expect(checkPlaces({ address: 'Main St, Orlando, FL 32801', state: 'FL' }, ['OR', 'IN']).state).toBe('miss');
  });
  it('says unknown when the listing does not say enough', () => {
    expect(checkPlaces(none, ['Texas']).state).toBe('unknown');
    expect(checkPlaces({ address: 'Rural route, near Hico' }, ['Texas']).state).toBe('unknown');
  });
  it('works as a rule: a miss on a must does not fit, in words, and is cleaned', () => {
    const rule = { field: 'location', op: 'in', value: ['Texas', 'Oklahoma'], weight: 'must' };
    expect(evaluate(tx, [rule]).fit).toBe(true);
    expect(evaluate(al, [rule]).fit).toBe(false);
    expect(evaluate(none, [rule]).maybe).toBe(true);
    expect(sayCriterion(rule)).toBe('In Texas or Oklahoma');
    expect(sayCriterion({ ...rule, value: ['A', 'B', 'C'] })).toBe('In A, B or C');
    expect(cleanCriteria([{ field: 'location', op: 'x', value: [' Texas ', 'texas', '', 7], weight: 'must' }, { field: 'location', value: [] }])).toEqual([{ field: 'location', op: 'in', value: ['Texas', '7'], weight: 'must' }]);
  });
});

describe('a list of states typed as one place', () => {
  const ok = { address: '1 Farm Rd, Durant, OK 74701', state: 'OK', county: 'Bryan', title: 'x' };
  const tx = { address: '2 Ranch Rd, Hico, TX 76457', state: 'Texas', county: 'Hamilton County', title: 'y' };
  const mo = { address: '9 Branch Rd, Bucyrus, Missouri 65444', state: 'MO', county: 'Texas', title: 'z' };
  it('splits states and keeps town, state together', () => {
    expect(splitPlaces('TX, OK')).toEqual(['TX', 'OK']);
    expect(splitPlaces('Texas or Oklahoma')).toEqual(['Texas', 'Oklahoma']);
    expect(splitPlaces('Dothan, AL')).toEqual(['Dothan, AL']);
    expect(splitPlaces('Dothan, AL; TX')).toEqual(['Dothan, AL', 'TX']);
  });
  it('the saved rule ["TX, OK"] means Texas or Oklahoma', () => {
    const rule = { field: 'location', op: 'in', value: ['TX, OK'], weight: 'must' };
    expect(evaluate(ok, [rule]).fit).toBe(true);
    expect(evaluate(tx, [rule]).fit).toBe(true);
    expect(evaluate(mo, [rule]).fit).toBe(false);
    expect(cleanCriteria([rule])[0].value).toEqual(['TX', 'OK']);
    expect(sayCriterion(rule)).toBe('In TX or OK');
  });
  it('names the musts a place misses', () => {
    const e = evaluate({ ...mo, price: 3000000 }, [{ field: 'location', op: 'in', value: ['TX', 'OK'], weight: 'must' }, { field: 'price', op: 'max', value: 800000, weight: 'must' }]);
    expect(missNote(e)).toBe('it misses In TX or OK; Price up to $800k');
  });
});

describe('map', () => {
  it('learns miles per minute from real road times, and falls back without them', async () => {
    const { milesPerMinute, hasSpot } = await import('./landModel.js');
    const a = { id: 'w', lat: 30, lng: -97 };
    const fallback = milesPerMinute([], [a]);
    assert.ok(Math.abs(fallback - 45 / 60 / 1.3) < 1e-9);
    const near = { id: 'x', lat: 30.2, lng: -97, drive: { w: { minutes: 20, how: 'road' } } };
    const far = { id: 'y', lat: 30.4, lng: -97, drive: { w: { minutes: 40, how: 'road' } } };
    const guess = { id: 'z', lat: 31, lng: -97, drive: { w: { minutes: 5, how: 'estimate' } } };
    const mpm = milesPerMinute([near, far, guess], [a]);
    assert.ok(Math.abs(mpm - miles(a, near) / 20) < 0.01, `got ${mpm}`);
    assert.equal(hasSpot({ lat: null, lng: null }), false);
    assert.equal(hasSpot({ lat: 0, lng: 0 }), true);
  });
  it('draws the wish-list limit and half of it, or default rings', async () => {
    const { driveRings } = await import('./landModel.js');
    const a = { id: 'w', lat: 30, lng: -97 };
    const rings = driveRings(a, [{ field: driveField('w'), op: 'max', value: 45, weight: 'must' }], 1);
    assert.deepEqual(rings.map((r) => [r.minutes, r.limit]), [[23, false], [45, true]]);
    assert.equal(rings[1].miles, 45);
    assert.deepEqual(driveRings(a, [], 1).map((r) => r.minutes), [15, 30, 60]);
  });
});
