import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupFindings, money, monthly, runway, sumIdeas } from './financesModel.js';

const sub = (o) => ({ key: `sub:${o.merchant.toLowerCase()}`, currency: 'USD', status: 'active', cadence: 'monthly', amount: 10, ...o });

test('monthly cost by cadence', () => {
  assert.equal(monthly(sub({ merchant: 'A', amount: 120, cadence: 'yearly' })), 10);
  assert.equal(Math.round(monthly(sub({ merchant: 'B', amount: 3, cadence: 'weekly' })) * 100), 1300);
  assert.equal(monthly(sub({ merchant: 'C', amount: null })), 0);
  assert.equal(monthly(sub({ merchant: 'D', cadence: 'irregular' })), 0);
});

test('money keeps cents under 100 and drops them above', () => {
  assert.equal(money(15.49), '$15.49');
  assert.equal(money(1204.4), '$1,204');
});

test('marks sort findings, and a charge after canceling comes back', () => {
  const result = {
    recurring: [
      sub({ merchant: 'Netflix', last_charged: '2026-11-20' }),
      sub({ merchant: 'Hulu', last_charged: '2026-10-01' }),
      sub({ merchant: 'Gym', last_charged: '2026-11-25' }),
      sub({ merchant: 'Old', status: 'canceled' }),
      sub({ merchant: 'Store' }),
    ],
    ideas: [
      { key: 'save:a', title: 'A', monthly_savings: 5 },
      { key: 'save:b', title: 'B', monthly_savings: 20 },
      { key: 'save:c', title: 'C', monthly_savings: null },
    ],
  };
  const marks = [
    { key: 'sub:hulu', mark: 'canceled', marked_at: '2026-11-01T00:00:00Z' },
    { key: 'sub:gym', mark: 'canceled', marked_at: '2026-11-10T00:00:00Z' },
    { key: 'sub:store', mark: 'not_recurring', marked_at: '2026-11-10T00:00:00Z' },
    { key: 'save:a', mark: 'hidden' },
  ];
  const g = groupFindings(result, marks);
  assert.deepEqual(g.active.map((r) => r.merchant), ['Netflix', 'Gym']);
  assert.equal(g.active[1].stillCharging, true);
  assert.deepEqual(g.stopped.map((r) => r.merchant), ['Hulu', 'Old', 'Store']);
  assert.deepEqual(g.ideas.map((i) => i.key), ['save:b', 'save:c']);
  assert.deepEqual(g.hiddenIdeas.map((i) => i.key), ['save:a']);
  assert.equal(sumIdeas(g.ideas), 20);
});

test('runway works charges forward from the last one', () => {
  const now = new Date(2026, 11, 2);
  const r = runway([
    sub({ merchant: 'Monthly', last_charged: '2026-10-15', amount: 9.99 }),
    sub({ merchant: 'Weekly', next_charge: '2026-12-03', cadence: 'weekly', amount: 5 }),
    sub({ merchant: 'Yearly', last_charged: '2026-03-01', cadence: 'yearly', amount: 99 }),
    sub({ merchant: 'Nothing' }),
  ], now);
  assert.deepEqual(r.charges.filter((c) => c.merchant === 'Monthly').map((c) => c.date), ['2026-12-15']);
  assert.deepEqual(r.charges.filter((c) => c.merchant === 'Weekly').map((c) => c.day), [1, 8, 15, 22, 29]);
  assert.equal(r.charges.some((c) => c.merchant === 'Yearly'), false);
  assert.equal(Math.round(r.total * 100), 3499);
  assert.equal(r.weeks[0].label, 'Today');
});

test('bubbles never overlap, and the biggest sits in the middle', async () => {
  const { packBubbles, bubbleItems } = await import('./financesModel.js');
  const active = [92, 48, 39, 34, 25, 18, 3, null, 12, 7, 60, 15].map((amount, i) => sub({ merchant: `M${i}`, amount }));
  const items = bubbleItems(active);
  assert.equal(items.length, active.length);
  assert.ok(items.every((b) => b.r >= 0.3 && b.r <= 1));
  for (const aspect of [0.8, 1, 2.2]) {
    const { circles, width, height } = packBubbles(items, aspect);
    assert.equal(circles.length, items.length);
    for (let i = 0; i < circles.length; i++) for (let j = i + 1; j < circles.length; j++) {
      const a = circles[i], b = circles[j];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r - 1e-6, `${a.key} and ${b.key} overlap`);
    }
    assert.equal(circles[0].x, 0);
    assert.ok(width > 0 && height > 0);
  }
  const many = Array.from({ length: 30 }, (_, i) => sub({ merchant: `N${i}`, amount: 30 - i }));
  const folded = bubbleItems(many, 18);
  assert.equal(folded.length, 18);
  assert.equal(folded.at(-1).more, 13);
});
