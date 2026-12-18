import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyHash, nextCheck, runnerKeyOk, takeResult } from './jobsRunner.mjs';
import { handle } from '../functions/jobs-runner.mjs';
import { seal } from './jobs.mjs';

process.env.HIVE_SIGNING_KEY = 'test-signing-key-for-the-runner-tests';

test('only the key whose hash is stored gets in', () => {
  const hash = keyHash('secret-key');
  assert.ok(runnerKeyOk('secret-key', hash));
  assert.ok(!runnerKeyOk('other', hash));
  assert.ok(!runnerKeyOk('', hash));
  assert.ok(!runnerKeyOk('secret-key', ''), 'no hash set, nobody gets in');
  assert.ok(!runnerKeyOk('secret-key', 'not-a-hash'));
});

const fake = (rows) => ({ as: async (fn) => fn((strings) => { const q = strings.join('?'); return q.includes('from jobs.vault v') ? rows.vault : q.includes('jobs.applications') ? rows.apps : []; }) });

test('next portal: login unsealed for the runner only, company applications attached', async () => {
  const ctx = fake({ vault: [{ id: 'v1', company: 'Acme Inc', portal_url: 'https://acme.test/login', username: 'eli', secret_cipher: seal('hunter2') }], apps: [{ company: 'Acme', title: 'Engineer', status: 'applied' }, { company: 'Other', title: 'x', status: 'applied' }] });
  const t = await nextCheck(ctx);
  assert.equal(t.password, 'hunter2');
  assert.deepEqual(t.applications, [{ title: 'Engineer', status: 'applied' }]);
  assert.equal(await nextCheck(fake({ vault: [], apps: [] })), null);
});

test('the door refuses a wrong key and never returns a password without the key', async () => {
  const req = (key, path = 'https://h.test/api/jobs/runner/next') => new Request(path, { headers: key ? { 'x-runner-key': key } : {} });
  const opts = { uid: '11111111-1111-1111-1111-111111111111', key: keyHash('k'), lookup: async () => ({}), context: () => fake({ vault: [{ id: 'v1', company: 'A', portal_url: 'https://a.test', username: 'u', secret_cipher: seal('pw') }], apps: [] }) };
  assert.equal((await handle(req(null), opts)).status, 401);
  assert.equal((await handle(req('nope'), opts)).status, 401);
  const ok = await handle(req('k'), opts);
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).task.password, 'pw');
  assert.equal((await handle(req('k'), { ...opts, uid: '' })).status, 503);
});

test('results: a captcha pings once with no status change; a readable page moves applications and pings', async () => {
  const pings = [];
  const send = async (t, n) => { pings.push(n.title); };
  let note = '';
  const state = { check_note: null };
  const ctx = { as: async (fn) => fn((strings, ...v) => {
    const q = strings.join('?');
    if (q.includes('select id, company, check_note')) return [{ id: 'v1', company: 'Acme', check_note: state.check_note }];
    if (q.includes('update jobs.vault set check_note')) { state.check_note = v[0]; note = v[0]; return []; }
    if (q.includes('from jobs.applications') && q.includes('select company, title, status')) return [{ company: 'Acme', title: 'Engineer', status: 'applied' }];
    if (q.includes('select id, company, title, status')) return [{ id: 'a1', company: 'Acme', title: 'Engineer', status: 'applied', assumed_from: null }];
    if (q.includes('jobs.events')) return [{ id: 'e1' }];
    return [];
  }) };
  const r1 = await takeResult(ctx, { id: 'v1', outcome: 'captcha' }, { send, uid: 'u' });
  assert.equal(r1.moved, 0);
  assert.match(note, /prove you are human/);
  assert.equal(pings.length, 1);
  await takeResult(ctx, { id: 'v1', outcome: 'captcha' }, { send, uid: 'u' });
  assert.equal(pings.length, 1, 'same trouble twice pings once');
  const claude = { beta: { messages: { create: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'record_portal_status', input: { updates: [{ title: 'Engineer', status: 'interview', note: 'Interview scheduled' }] } }] }) } } };
  const r2 = await takeResult(ctx, { id: 'v1', outcome: 'ok', text: 'Engineer: Interview scheduled for Friday' }, { claude, send, uid: 'u' });
  assert.equal(r2.moved, 1);
  assert.equal(r2.changes[0].to, 'interview');
  assert.ok(pings.some((t) => /Acme/.test(t) && /interview/.test(t)));
});

test('pdf queue: the next waiting source is handed out, and only a real PDF is stored', async () => {
  const { nextPdf, takePdf } = await import('./jobsRunner.mjs');
  const calls = [];
  const ctx = { as: (fn) => fn(async (strings, ...v) => { const q = strings.join('?'); calls.push([q, v]); if (q.includes('select p.id')) return [{ id: 'p1', name: 'r.tex', mime: 'application/x-tex', bytes_b64: 'eA==' }]; return [{ id: 'p1' }]; }) };
  assert.deepEqual(await nextPdf(ctx), { id: 'p1', name: 'r.tex', mime: 'application/x-tex', bytes_b64: 'eA==' });
  const good = Buffer.concat([Buffer.from('%PDF-1.5\n'), Buffer.alloc(400, 1)]).toString('base64');
  assert.equal((await takePdf(ctx, { id: 'p1', pdf_b64: good })).ok, true);
  assert.equal((await takePdf(ctx, { id: 'p1', pdf_b64: Buffer.from('not a pdf'.repeat(50)).toString('base64') })).ok, false);
  assert.ok(calls.some(([q]) => q.includes("status = 'failed'")));
});

test('work history: log bullets are parsed, generalized and stored without originals', async () => {
  const { parseLog, takeHistory } = await import('./jobsHistory.mjs');
  const md = '---\ntitle: x\n---\n## 2026-12-17\n- [Falcon] Merged soft delete - 0.7 s vs 4.4 s - evidence: abc123\n- [Falcon] Maybe did a thing (unconfirmed)\n## Cautions\n- do not use this\n';
  const items = parseLog(md);
  assert.equal(items.length, 1);
  const rows = [];
  const tx = Object.assign(async (s, ...v) => (String(s[0]).includes('select') ? [] : (rows.push(v), [])), {});
  const ctx = { as: (f) => f(tx) };
  const claude = { messages: { create: async () => ({ content: [{ text: '1. Shipped soft delete and a trash page, cutting a list query from 4.4 s to 0.7 s' }] }) } };
  const r = await takeHistory(ctx, md, { sensitive_terms: ['Falcon'] }, { claude });
  assert.deepEqual([r.seen, r.kept, r.skipped], [1, 1, 0]);
  assert.ok(!JSON.stringify(rows).includes('abc123'));
  const bad = { messages: { create: async () => ({ content: [{ text: '1. Improved Falcon deletes' }] }) } };
  assert.equal((await takeHistory(ctx, md, { sensitive_terms: ['Falcon'] }, { claude: bad })).skipped, 1);
});
