import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PRESETS, cleanCriteria, driveField, estimateDrive, evaluate, headline, miles, money, questions, rank, sayCriterion } from './landModel.js';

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
