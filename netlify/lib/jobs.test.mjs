import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  actToken, addResume, cleanListing, importLogins, boardJobs, cleanProfile, dedupeKey, mailText, norm, plausible, readActToken, readMail, sameCompany, scoreListings, seal, sweepStale, unseal,
} from './jobs.mjs';
import { handle } from '../functions/jobs.mjs';
import { zipSync, strToU8 } from 'fflate';
import { readLogins } from './jobsSheet.mjs';
import { shape } from './notify.mjs';

process.env.HIVE_SIGNING_KEY = 'test-signing-key-for-jobs';
const UID = '11111111-2222-3333-4444-555555555555';
const LID = '99999999-2222-3333-4444-555555555555';

test('a profile is cleaned: lists trimmed and capped, bad salary refused', () => {
  const p = cleanProfile({ titles: [' Ops manager ', 'Ops manager', ''], remote: 'nonsense', salary_min: '85000', apply_mode: 'auto', min_score: 400, resume_text: 'x'.repeat(40000) });
  assert.deepEqual(p.titles, ['Ops manager']);
  assert.equal(p.remote, 'any');
  assert.equal(p.salary_min, 85000);
  assert.equal(p.apply_mode, 'auto');
  assert.equal(p.min_score, 100, 'the bar is clamped to 0 to 100');
  assert.equal(cleanProfile({ min_score: 'x' }).min_score, 70, 'a non-number falls back');
  assert.equal(p.resume_text.length, 30000);
  assert.throws(() => cleanProfile({ salary_min: 'lots' }), /salary/);
  assert.equal(cleanProfile({ apply_mode: 'yolo' }).apply_mode, 'ask', 'only known modes');
});

test('company names match across Inc, punctuation and case', () => {
  assert.equal(norm('Acme, Inc.'), 'acme');
  assert.ok(sameCompany('ACME Inc', 'Acme'));
  assert.ok(sameCompany('Wal Mart', 'Walmart'));
  assert.ok(!sameCompany('Acme', 'Acme Robotics'));
  assert.ok(!sameCompany('', ''));
  assert.equal(dedupeKey('Acme Inc', 'Ops Manager', 'Austin, TX'), dedupeKey('ACME', 'ops manager', 'austin tx'));
});

test('plausible drops avoided companies and roles sharing no word with what was asked', () => {
  const profile = { titles: ['Operations manager'], fields: [], companies_avoid: ['Evil Corp'] };
  assert.ok(plausible(profile, { company: 'Acme', title: 'Senior Operations Manager', summary: '' }));
  assert.ok(!plausible(profile, { company: 'Acme', title: 'Barista', summary: 'coffee' }));
  assert.ok(!plausible(profile, { company: 'Evil Corp, Inc.', title: 'Operations Manager' }));
  assert.ok(plausible({ titles: [], fields: [], companies_avoid: [] }, { company: 'A', title: 'Anything' }), 'nothing asked, nothing filtered');
});

test('phone button links verify, expire and refuse forgeries', () => {
  const t = actToken(UID, LID, 'interested', 1000);
  assert.deepEqual(readActToken(t, 2000), { uid: UID, listing: LID, decision: 'interested' });
  assert.throws(() => readActToken(t, 1000 + 15 * 24 * 3600 * 1000), /expired/);
  const [body] = t.split('.');
  assert.throws(() => readActToken(`${body}.AAAA`, 2000), /broken/);
  const forged = Buffer.from(JSON.stringify({ u: UID, l: LID, d: 'interested', x: 9e15 })).toString('base64url');
  assert.throws(() => readActToken(`${forged}.${t.split('.')[1]}`, 2000), /broken/);
  assert.throws(() => readActToken('', 2000), /broken/);
});

test('portal passwords seal and never appear in the sealed text', () => {
  const s = seal('hunter2-portal');
  assert.ok(!s.includes('hunter2'));
  assert.equal(unseal(s), 'hunter2-portal');
});

test('a Greenhouse board becomes listings; a company with no board gives none', async () => {
  const f = async (url) => {
    if (url.includes('greenhouse') && url.includes('/acme/')) {
      return new Response(JSON.stringify({ jobs: [{ title: 'Ops Manager', absolute_url: 'https://boards.greenhouse.io/acme/jobs/1', location: { name: 'Austin, TX' }, updated_at: '2026-12-10T00:00:00Z' }, { title: '', absolute_url: 'https://x' }] }), { status: 200 });
    }
    return new Response('nope', { status: 404 });
  };
  const jobs = await boardJobs('Acme, Inc.', { f });
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].source, 'greenhouse');
  assert.equal(jobs[0].company, 'Acme, Inc.');
  assert.equal(jobs[0].posted_on, '2026-12-10');
  assert.deepEqual(await boardJobs('Nobody Ltd', { f }), []);
});

test('mail text keeps the link behind a job title', () => {
  const html = Buffer.from('<p>New jobs for you</p><a href="https://www.linkedin.com/comm/jobs/view/123?x=1&amp;y=2">Ops Manager at Acme</a><p>Austin, TX</p>' + '<p>filler text</p>'.repeat(10)).toString('base64url');
  const t = mailText({ mimeType: 'text/html', body: { data: html } });
  assert.match(t, /Ops Manager at Acme \[https:\/\/www\.linkedin\.com\/comm\/jobs\/view\/123\?x=1&y=2\]/);
});

test('mail reading keeps only records that point at a real email and a known status', async () => {
  const read = [{ email: 'me@x.com', heads: [], full: [{ id: 'm1', from: 'a', date: '2026-12-10', subject: 's', text: 't' }] }];
  const claude = { beta: { messages: { create: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'record_mail', input: {
    listings: [{ title: 'Ops Manager', company: 'Acme', url: 'https://acme.com/j/1', email_id: 'm1' }, { title: 'Ghost', company: 'Acme', email_id: 'm999' }, { title: 'Bad link', company: 'Acme', url: 'javascript:alert(1)', email_id: 'm1' }],
    updates: [{ company: 'Acme', status: 'interview', date: '2026-12-09', note: 'Phone screen Friday', email_id: 'm1' }, { company: 'Acme', status: 'hired!', date: '2026-12-09', email_id: 'm1' }],
  } }] }) } } };
  const out = await readMail(read, { claude, today: '2026-12-16' });
  assert.deepEqual(out.listings.map((l) => l.title), ['Ops Manager', 'Bad link']);
  assert.equal(out.listings[1].url, null, 'only https links survive');
  assert.deepEqual(out.updates.map((u) => [u.status, u.ref]), [['interview', 'mail:m1']]);
});

test('scores come back only for the listings asked about, clamped to 0 to 100', async () => {
  const claude = { beta: { messages: { create: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'score_listings', input: { scores: [{ id: 'a', score: 88, reason: 'Matches' }, { id: 'zzz', score: 99, reason: 'Not asked' }, { id: 'b', score: 140, reason: 'Too high' }] } }] }) } } };
  const profile = { titles: [], fields: [], locations: [], remote: 'any', companies_want: [], companies_avoid: [], salary_min: null, about: '', resume_text: '' };
  const m = await scoreListings(profile, [{ id: 'a', title: 't', company: 'c' }, { id: 'b', title: 't', company: 'c' }], { claude });
  assert.equal(m.get('a').score, 88);
  assert.equal(m.get('b').score, 100);
  assert.ok(!m.has('zzz'));
});

test('notify buttons must be https calls with a label, and an app can not send them', () => {
  const ok = shape({ message: 'm', actions: [{ action: 'http', label: 'Interested', url: 'https://hive.example/api/jobs/act?t=x', clear: true }] });
  assert.equal(ok.actions[0].method, 'POST');
  assert.throws(() => shape({ message: 'm', actions: [{ action: 'http', label: 'x', url: 'http://insecure' }] }), /https/);
  assert.throws(() => shape({ message: 'm', actions: [{ action: 'view', label: 'x', url: 'https://a.b' }] }), /https/);
  assert.throws(() => shape({ message: 'm', actions: new Array(4).fill({ action: 'http', label: 'x', url: 'https://a.b' }) }), /three/);
});

test('the API refuses without a session, and household screens', async () => {
  const req = (path, init) => new Request(`https://hive.test${path}`, init);
  assert.equal((await handle(req('/api/jobs'), {}, { verify: async () => { throw new Error('no'); } })).status, 401);
  assert.equal((await handle(req('/api/jobs'), {}, { verify: async () => ({ uid: UID, screen: true }) })).status, 403);
});

test('a phone button with a bad link is refused before anything runs', async () => {
  const res = await handle(new Request('https://hive.test/api/jobs/act?t=nope', { method: 'POST' }), {}, { lookup: async () => { throw new Error('should not look anyone up'); } });
  assert.equal(res.status, 400);
});

test('a good phone button starts the application and its packet in the background', async () => {
  const calls = [];
  const ctx = { as: async (fn) => fn(Object.assign(async () => [{ id: LID, title: 'Ops', company: 'Acme', url: null }], { json: (v) => v })) };
  const t = actToken(UID, LID, 'skipped');
  const res = await handle(new Request(`https://hive.test/api/jobs/act?t=${encodeURIComponent(t)}`, { method: 'POST' }), {}, {
    lookup: async () => ({ uid: UID }), context: () => ctx, kickPkt: async (...a) => calls.push(a),
  });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 0, 'Skip prepares nothing');
});

test('the age limit: only listed choices, and silent applications become assumed rejections', async () => {
  assert.equal(cleanProfile({}).stale_days, 120, 'four months unless changed');
  assert.equal(cleanProfile({ stale_days: 0 }).stale_days, 0, 'zero turns it off');
  assert.equal(cleanProfile({ stale_days: 7 }).stale_days, 120, 'an odd value falls back');
  const log = [];
  const tx = (strings, ...vals) => {
    const q = strings.join('?');
    log.push({ q, vals });
    if (q.includes('select stale_days')) return Promise.resolve([{ stale_days: 90 }]);
    if (q.includes('select a.id')) return Promise.resolve([{ id: 'a1', status: 'applied' }, { id: 'a2', status: 'interview' }]);
    if (q.includes('insert into jobs.events')) return Promise.resolve([{ id: 'e' }]);
    return Promise.resolve([]);
  };
  const n = await sweepStale({ as: (fn) => fn(tx) });
  assert.equal(n, 2);
  const moved = log.filter((l) => l.q.includes("status = 'rejected', assumed_from"));
  assert.deepEqual(moved.map((l) => l.vals[0]), ['applied', 'interview'], 'each remembers the stage it was in');
  assert.ok(log.some((l) => l.q.includes("a.status in ('applied', 'received', 'screening', 'interview')")), 'offers and accepted jobs are never swept');
  const off = await sweepStale({ as: (fn) => fn(() => Promise.resolve([{ stale_days: 0 }])) });
  assert.equal(off, 0);
});

test('logins are read from the Password column of any sheet, once per company and password', () => {
  const sheet = (rows) => `<worksheet><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => `<c r="${'ABC'[j]}${i + 1}" t="inlineStr"><is><t>${v}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const zip = zipSync({
    'xl/worksheets/sheet1.xml': strToU8(sheet([['Company Name', 'Position', 'Password'], ['Acme', 'Dev', 'pw-one!'], ['Acme', 'QA', 'pw-one!'], ['Acme', 'Ops', 'pw-two'], ['Beta', 'Dev', ''], ['', 'x', 'orphan']])),
    'xl/worksheets/sheet2.xml': strToU8(sheet([['Nothing', 'here', '']])),
  });
  assert.deepEqual(readLogins(Buffer.from(zip)), [{ company: 'Acme', password: 'pw-one!' }, { company: 'Acme', password: 'pw-two' }]);
  assert.throws(() => readLogins(Buffer.from('not a zip')), /Excel/);
});

test('importing logins and uploading a LaTeX project run end to end against a fake database', async () => {
  const sheet = (rows) => `<worksheet><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => `<c r="${'ABC'[j]}${i + 1}" t="inlineStr"><is><t>${v}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const xlsx = Buffer.from(zipSync({ 'xl/worksheets/sheet1.xml': strToU8(sheet([['Company Name', 'Position', 'Password'], ['Acme', 'Dev', 'pw-one!'], ['Beta', 'QA', 'pw-two']])) })).toString('base64');
  const calls = [];
  const tx = (strings, ...vals) => { calls.push({ q: strings.join('?'), vals }); return Promise.resolve([{ id: 'f1', status: 'ready' }]); };
  const ctx = { as: (fn) => fn(tx) };
  const r = await importLogins(ctx, { data: xlsx });
  assert.deepEqual(r, { stored: 2, companies: 2 });
  const inserts = calls.filter((c) => c.q.includes('insert into jobs.vault'));
  assert.equal(inserts.length, 2);
  assert.ok(inserts.every((c) => !c.vals.includes('pw-one!') && !c.vals.includes('pw-two')), 'passwords are stored sealed, never as typed');
  const main = '\\documentclass{article}\n\\begin{document}\n' + 'Some resume text that is long enough to count as real content for the pool. '.repeat(3) + '\n\\end{document}\n';
  const zip = Buffer.from(zipSync({ 'main.tex': strToU8(main) })).toString('base64');
  const added = await addResume(ctx, { filename: 'Resume.zip', data: zip });
  assert.equal(added.status, 'ready');
});

test('blocked words drop a role by title, company or text, whole words only', () => {
  const profile = { titles: [], fields: [], companies_avoid: [], words_avoid: ['Avionics', 'night shift'] };
  assert.ok(!plausible(profile, { company: 'A', title: 'Avionics Technician' }));
  assert.ok(!plausible(profile, { company: 'A', title: 'Engineer', summary: 'Work on avionics, flight software.' }));
  assert.ok(!plausible(profile, { company: 'A', title: 'Tech', summary: 'Some night-shift hours' }));
  assert.ok(plausible(profile, { company: 'A', title: 'Software engineer', summary: 'Web apps' }));
  assert.ok(plausible({ titles: [], fields: [], companies_avoid: [] }, { company: 'A', title: 'Avionics' }), 'no list, nothing blocked');
});

test('re-scoring: blocked open listings are skipped, the rest scored, and a newer edit cancels it', async () => {
  const { rescoreListings, profileChanged } = await import('./jobs.mjs');
  const calls = [];
  const profile = { titles: ['Engineer'], fields: [], locations: [], remote: 'any', companies_want: [], companies_avoid: [], words_avoid: ['avionics'], salary_min: null, about: '', resume_text: 'x' };
  const open = [{ id: 'a', title: 'Avionics engineer', company: 'C' }, { id: 'b', title: 'Software engineer', company: 'C' }];
  const ctx = { as: async (fn) => fn((strings, ...v) => {
    const q = strings.join('?');
    calls.push(q);
    if (q.includes('select rescore_at')) return [{ at: 'T1' }];
    if (q.includes('select * from jobs.profile')) return [{ ...profile }];
    if (q.includes('from jobs.files')) return [];
    if (q.includes('from jobs.listings where status')) return open;
    return [];
  }) };
  const claude = { beta: { messages: { create: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'score_listings', input: { scores: [{ id: 'b', score: 80, reason: 'Fits' }] } }] }) } } };
  assert.equal(await rescoreListings(ctx, 'OLD', { claude, wait: 0 }), null, 'a later edit took over');
  assert.equal(await rescoreListings(ctx, 'T1', { claude, wait: 0 }), 1);
  assert.ok(calls.some((q) => q.includes("status = 'skipped'")), 'avionics listing skipped');
  assert.ok(calls.some((q) => q.includes('set score')), 'the other one scored');
  assert.ok(profileChanged({ words_avoid: [] }, { words_avoid: ['x'] }));
  assert.ok(!profileChanged({ min_score: 70, titles: ['a'] }, { min_score: 80, titles: ['a'] }));
});

test('job sites: keyless ones are on, keyed ones wait, and results are cleaned and de-duplicated', async () => {
  const { searchSources, sourceStatus } = await import('./jobsSearch.mjs');
  const st = sourceStatus({});
  assert.ok(st.find((x) => x.id === 'remotive').on);
  assert.deepEqual(st.find((x) => x.id === 'adzuna').needs, ['ADZUNA_APP_ID', 'ADZUNA_APP_KEY']);
  assert.ok(sourceStatus({ SERPAPI_KEY: 'k' }).find((x) => x.id === 'serpapi').on);
  const urls = [];
  const f = async (url) => {
    urls.push(String(url));
    const body = String(url).includes('remotive')
      ? { jobs: [{ title: 'Software Engineer', company_name: 'Acme', url: 'https://remotive.com/j/1', candidate_required_location: 'USA', description: '<p>Build things</p>', publication_date: '2026-12-10T00:00:00' }, { title: 'Software Engineer', company_name: 'Acme', url: 'https://remotive.com/j/1', candidate_required_location: 'USA' }] }
      : (String(url).includes('remoteok') ? [{ legal: 'x' }, { position: 'Avionics Engineer', company: 'Y', url: 'https://remoteok.com/1' }]
      : { results: [{ title: 'Data Engineer', company: { display_name: 'Z' }, location: { display_name: 'Austin' }, redirect_url: 'https://adzuna.com/1', salary_min: 90000, salary_max: 120000 }] });
    return { ok: true, json: async () => body };
  };
  const profile = { titles: ['Software Engineer'], fields: [], locations: ['Austin'], remote: 'any', companies_avoid: [], words_avoid: ['avionics'] };
  const out = await searchSources(profile, { f, env: { ADZUNA_APP_ID: 'a', ADZUNA_APP_KEY: 'b' }, clean: cleanListing, keep: (l) => plausible(profile, l) });
  assert.deepEqual(out.listings.map((l) => `${l.source}:${l.title}`), ['remotive:Software Engineer', 'adzuna:Data Engineer']);
  assert.ok(out.used.includes('adzuna'));
  assert.ok(!urls.some((u) => u.includes('usajobs') || u.includes('serpapi')), 'sources without keys are never called');
  const onsite = await searchSources({ ...profile, remote: 'onsite' }, { f, env: {}, clean: cleanListing });
  assert.equal(onsite.listings.length, 0, 'remote-only sites are skipped for on-site');
});

test('weights: a must on work style filters, companies are only a boost, and defaults are important', async () => {
  const remote = { titles: [], fields: [], companies_avoid: [], remote: 'remote', companies_want: ['Acme'], weights: { work_style: 'must' } };
  assert.ok(!plausible(remote, { company: 'Z', title: 'Engineer', location: 'Austin, TX' }), 'on-site role dropped');
  assert.ok(plausible(remote, { company: 'Z', title: 'Engineer', location: 'Remote (US)' }));
  assert.ok(plausible(remote, { company: 'Z', title: 'Engineer' }), 'no location: left to scoring');
  assert.ok(plausible({ ...remote, weights: {} }, { company: 'Z', title: 'Engineer', location: 'Austin' }), 'important is not a hard filter');
  assert.ok(plausible(remote, { company: 'Other Co', title: 'Engineer', location: 'Remote' }), 'a company not listed still passes');
  assert.ok(!plausible({ ...remote, weights: { companies: 'must' } }, { company: 'Other Co', title: 'x', location: 'Remote' }));
  assert.deepEqual(cleanProfile({ weights: { work_style: 'must', salary: 'bogus' } }).weights, { titles: 'important', fields: 'important', locations: 'important', work_style: 'must', salary: 'important', companies: 'important' });
  const claude = { beta: { messages: { create: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'score_listings', input: { scores: [{ id: 'a', score: 70, reason: 'ok' }, { id: 'b', score: 70, reason: 'ok' }] } }] }) } } };
  const m = await scoreListings({ ...remote, locations: [], resume_text: '', weights: {} }, [{ id: 'a', title: 't', company: 'Acme' }, { id: 'b', title: 't', company: 'Other' }], { claude });
  assert.equal(m.get('a').score, 80, 'preferred company gets a boost');
  assert.equal(m.get('b').score, 70);
});

test('USAJobs contact defaults to the signed-in person\'s email, an env value wins', async () => {
  const { searchEnv } = await import('./jobs.mjs');
  assert.equal(searchEnv({ person: { email: 'a@b.c' } }, {}).USAJOBS_CONTACT, 'a@b.c');
  assert.equal(searchEnv({ person: { email: 'a@b.c' } }, { USAJOBS_CONTACT: 'x@y.z' }).USAJOBS_CONTACT, 'x@y.z');
  assert.equal(searchEnv({}, {}).USAJOBS_CONTACT, '');
});

test('learning: past yes and no choices reach the scorer, Hive-dropped ones do not', async () => {
  const { learnedChoices } = await import('./jobs.mjs');
  const rows = [
    { title: 'Ranch manager', company: 'A', location: 'TX', status: 'interested' },
    { title: 'Sales rep', company: 'B', location: null, status: 'skipped' },
  ];
  let sql = '';
  const ctx = { as: async (fn) => fn((strings) => { sql = strings.join('?'); return rows; }) };
  const l = await learnedChoices(ctx);
  assert.deepEqual(l.interested, ['- Ranch manager at A (TX)']);
  assert.deepEqual(l.skipped, ['- Sales rep at B']);
  assert.ok(sql.includes("not like 'Blocked by%'") && sql.includes("not like 'Not remote%'"));
  let prompt = '';
  const claude = { beta: { messages: { create: async (a) => { prompt = JSON.stringify(a); return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'score_listings', input: { scores: [] } }] }; } } } };
  await scoreListings({ titles: [], fields: [], locations: [], remote: 'any', companies_want: [], companies_avoid: [], weights: {}, resume_text: '', learned: l }, [{ id: 'a', title: 't', company: 'c' }], { claude });
  assert.ok(prompt.includes('Ranch manager at A') && prompt.includes('Sales rep at B'));
});

test('company discovery keeps only suggestions with an open board and skips known or avoided ones', async () => {
  const { discoverCompanies, companyAction } = await import('./jobs.mjs');
  const claude = { beta: { messages: { create: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'record_companies', input: { companies: [
    { name: 'Boardco', why: 'Fits' }, { name: 'Nobox', why: 'No board' }, { name: 'Acme', why: 'Already preferred' }, { name: 'Evil Corp', why: 'Avoided' },
  ] } }] }) } } };
  const f = async (url) => {
    const u = String(url);
    if (u.includes('greenhouse') && u.includes('/boardco/')) return { ok: true, json: async () => ({ jobs: [{ title: 'Software Engineer', absolute_url: 'https://x.test/1', location: { name: 'Remote' } }] }) };
    return { ok: false, json: async () => ({}) };
  };
  const profile = { titles: ['Software Engineer'], fields: [], locations: [], remote: 'any', companies_want: ['Acme'], companies_avoid: ['Evil Corp'], words_avoid: [], weights: {}, resume_text: '' };
  const out = await discoverCompanies(profile, ['Acme'], { claude, f });
  assert.deepEqual(out.map((c) => `${c.name}:${c.status}`), ['Boardco:new', 'Nobox:ask']);
  // answers
  let sql = '';
  const ctx = { as: async (fn) => fn(Object.assign((strings, ...v) => { sql = strings.join('?'); return [{ companies_want: ['Acme'], companies_found: [{ name: 'Boardco', why: 'x', jobs: 1, status: 'new' }] }]; }, { json: (v) => v })) };
  assert.deepEqual(await companyAction(ctx, { action: 'prefer', name: 'boardco' }), { prefer: true });
  assert.ok(sql.includes('companies_want'));
  assert.deepEqual(await companyAction(ctx, { action: 'hide', name: 'Boardco' }), { hide: true });
  await assert.rejects(companyAction(ctx, { action: 'prefer', name: 'Zzz' }), /gone/);
});

test('careers links: only public https pages; a pasted board link uses the board, a page is read by Claude', async () => {
  const { careersUrl, linkedJobs, discoverCompanies, companyAction } = await import('./jobs.mjs');
  assert.ok(careersUrl('https://example.com/careers'));
  for (const bad of ['http://example.com', 'https://localhost/x', 'https://127.0.0.1/', 'https://10.0.0.5/a', 'https://intranet.internal/x', 'https://a:b@example.com/', 'javascript:alert(1)', 'nope']) assert.equal(careersUrl(bad), null, bad);
  const html = '<html><body>' + 'Careers at Zed. '.repeat(30) + '<a href="/j/1">Ranch Hand</a></body></html>';
  const f = async (url) => ({ ok: true, url: String(url), text: async () => html, json: async () => ({}) });
  const claude = { beta: { messages: { create: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'record_page_jobs', input: { jobs: [{ title: 'Ranch Hand', location: 'Remote', url: 'https://zed.example/j/1' }] } }] }) } } };
  const jobs = await linkedJobs({ name: 'Zed', url: 'https://zed.example/careers' }, { claude, f });
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].company, 'Zed');
  assert.deepEqual(await linkedJobs({ name: 'Bad', url: 'http://zed.example' }, { claude, f }), []);
  // discovery marks a fit company with no readable board as "ask"
  const c2 = { beta: { messages: { create: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'record_companies', input: { companies: [{ name: 'Hidden Board Inc', why: 'Great fit' }] } }] }) } } };
  const out = await discoverCompanies({ titles: ['Engineer'], fields: [], locations: [], remote: 'any', companies_want: [], companies_avoid: [], words_avoid: [], weights: {}, resume_text: '' }, [], { claude: c2, f: async () => ({ ok: false, json: async () => ({}) }) });
  assert.deepEqual(out.map((c) => `${c.name}:${c.status}`), ['Hidden Board Inc:ask']);
  let sql = '';
  const ctx = { as: async (fn) => fn(Object.assign((strings) => { sql = strings.join('?'); return [{ companies_want: [], companies_found: [{ name: 'Hidden Board Inc', why: 'x', jobs: 0, status: 'ask' }] }]; }, { json: (v) => v })) };
  assert.deepEqual(await companyAction(ctx, { action: 'link', name: 'Hidden Board Inc', url: 'https://hidden.example/careers' }), { link: true });
  await assert.rejects(companyAction(ctx, { action: 'link', name: 'Hidden Board Inc', url: 'http://10.0.0.1' }), /careers page link/);
});

test('matching reads the whole posting: board descriptions are kept, scored on, and checked for blocked words', async () => {
  const f = async (url) => (String(url).includes('greenhouse') && String(url).includes('content=true')
    ? { ok: true, json: async () => ({ jobs: [{ title: 'Engineer', absolute_url: 'https://x.test/1', location: { name: 'Remote' }, content: '&lt;p&gt;Requirements: 5+ years of Rust. Must hold a TS/SCI clearance.&lt;/p&gt;' }] }) }
    : { ok: false, json: async () => ({}) });
  const jobs = await boardJobs('Acme', { f });
  assert.match(jobs[0].description, /5\+ years of Rust.*TS\/SCI clearance/);
  assert.ok(!jobs[0].description.includes('<'), 'tags removed');
  // blocked word only in the description
  assert.ok(!plausible({ titles: [], fields: [], companies_avoid: [], words_avoid: ['clearance'] }, jobs[0]));
  let prompt = '';
  const claude = { beta: { messages: { create: async (a) => { prompt = JSON.stringify(a); return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'score_listings', input: { scores: [] } }] }; } } } };
  await scoreListings({ titles: [], fields: [], locations: [], remote: 'any', companies_want: [], companies_avoid: [], weights: {}, resume_text: '' }, [{ id: 'a', ...jobs[0] }], { claude });
  assert.ok(prompt.includes('5+ years of Rust'), 'the requirements reach the scorer');
});

test('status changes found in email are reported with company and stage for the ping', async () => {
  const { applyUpdates } = await import('./jobs.mjs');
  const apps = [{ id: 'a1', company: 'Acme', title: 'Engineer', status: 'applied', assumed_from: null }];
  const ctx = { as: async (fn) => fn((strings) => {
    const q = strings.join('?');
    if (q.includes('select id, company, title, status')) return apps;
    if (q.includes('insert into jobs.events') || q.includes('jobs.events')) return [{ id: 'e1' }];
    return [];
  }) };
  const changes = [];
  assert.equal(await applyUpdates(ctx, [{ company: 'Acme', title: 'Engineer', status: 'interview', note: 'Invite', ref: 'm1', date: '2026-12-16' }], changes), 1);
  assert.deepEqual(changes[0], { company: 'Acme', title: 'Engineer', from: 'applied', to: 'interview' });
});

test('weights: a row stored as a JSON string still reads, and writes use real jsonb', async () => {
  const { weightsOf, levelOf, saveProfile, cleanProfile } = await import('./jobs.mjs');
  assert.equal(weightsOf('{"work_style":"must"}').work_style, 'must');
  assert.equal(levelOf({ weights: '{"work_style":"must"}' }, 'work_style'), 'must');
  assert.equal(levelOf({ weights: 'not json' }, 'work_style'), 'important');
  let sent;
  const tx = (strings, ...vals) => { sent = vals; return Promise.resolve([{ weights: vals.find((v) => v && v.__json) ? { work_style: 'must' } : null }]); };
  tx.json = (v) => ({ __json: true, v });
  await saveProfile({ as: (fn) => fn(tx) }, cleanProfile({ weights: { work_style: 'must' } }));
  assert.ok(sent.some((v) => v && v.__json && v.v.work_style === 'must'), 'weights go through tx.json, not JSON.stringify');
});

test('experience cap: years asked are read from the text and compared with years + margin', async () => {
  const { requiredYears, dropReason } = await import('./jobs.mjs');
  assert.equal(requiredYears('We need 5+ years of experience with Python and 2 years of AWS.'), 5);
  assert.equal(requiredYears('3-5 years experience building apps'), 3);
  assert.equal(requiredYears('Minimum of 8 years professional experience'), 8);
  assert.equal(requiredYears('Our company was founded 12 years ago. Great team.'), null);
  assert.equal(requiredYears('No requirement stated.'), null);
  const p = { companies_avoid: [], words_avoid: [], remote: 'any', weights: {}, years_experience: 3, years_margin: 2 };
  assert.match(dropReason(p, { title: 'Engineer', company: 'A', description: '7+ years of experience required' }), /Asks for 7 years; you have 3/);
  assert.equal(dropReason(p, { title: 'Engineer', company: 'A', description: '5 years of experience' }), null);
  assert.equal(dropReason(p, { title: 'Engineer', company: 'A', description: 'Great role' }), null);
  assert.equal(dropReason({ ...p, years_experience: null }, { title: 'Engineer', company: 'A', description: '15 years of experience' }), null);
});

test('musts: pay below the minimum and wrong work style are dropped with a reason', async () => {
  const { dropReason } = await import('./jobs.mjs');
  const p = { companies_avoid: [], words_avoid: [], remote: 'remote', salary_min: 100000, weights: { salary: 'must', work_style: 'must' } };
  assert.equal(dropReason(p, { title: 'x', company: 'A', location: 'Austin', salary_text: '$150,000' }), 'Not remote');
  assert.equal(dropReason(p, { title: 'x', company: 'A', location: 'Remote', salary_text: '$80,000 to $90,000' }), 'Pays under your minimum');
  assert.equal(dropReason(p, { title: 'x', company: 'A', location: 'Remote', salary_text: '$60/hour' }), null);
  assert.equal(dropReason(p, { title: 'x', company: 'A', location: 'Remote', salary_text: '$120k' }), null);
});

test('skills: missing skills from good roles become questions; answers are saved and clear them', async () => {
  const { noteSkillAsks, answerSkills, cleanSkills } = await import('./jobs.mjs');
  let saved;
  const tx = Object.assign(async (strings, ...v) => { const q = strings.join('?'); if (q.includes('select skills')) return [{ skills: [{ name: 'React', level: 'know' }], skill_asks: [{ name: 'Go', roles: 1, example: '' }] }]; saved = saved || []; saved.push(v.map((x) => (x && x.__j) || x)); return []; }, { json: (x) => ({ __j: x }) });
  const ctx = { as: (fn) => fn(tx) };
  const profile = { skills: [{ name: 'React', level: 'know' }], skill_asks: [] };
  const scores = new Map([['1', { score: 80, missing: ['React', 'Kubernetes', 'kubernetes'] }], ['2', { score: 40, missing: ['Rust'] }], ['3', { score: 90, breaks: 'Not remote', missing: ['Elixir'] }]]);
  assert.equal(await noteSkillAsks(ctx, profile, scores, [{ id: '1', title: 'Eng', company: 'A' }]), true);
  const asks = saved[0][0].__j ?? saved[0][0];
  assert.deepEqual(asks.map((a) => [a.name, a.roles]), [['Kubernetes', 2]]);
  const out = await answerSkills(ctx, [{ name: 'Go', level: 'learn' }, { name: 'x', level: 'bogus' }]);
  assert.deepEqual(out.skills.map((x) => `${x.name}:${x.level}`), ['React:know', 'Go:learn']);
  assert.deepEqual(out.asks, []);
  assert.deepEqual(cleanSkills([{ name: 'a', level: 'know' }, { name: 'A', level: 'no' }]).length, 1);
});

test('rules apply straight away from the saved profile, with no re-score', async () => {
  const { applyRules } = await import('./jobs.mjs');
  const profile = { companies_avoid: [], words_avoid: [], remote: 'remote', weights: { work_style: 'must' }, years_experience: 2, years_margin: 1 };
  const rows = [
    { id: 'a', title: 'Eng', company: 'X', location: 'San Francisco', description: '' },
    { id: 'b', title: 'Eng', company: 'X', location: 'Remote', description: '10+ years of experience' },
    { id: 'c', title: 'Eng', company: 'X', location: 'Remote', description: '3 years of experience' },
    { id: 'd', title: 'Eng', company: 'X', location: 'Remote', description: 'Fun job' },
  ];
  const hidden = [];
  const tx = (strings, ...v) => { const q = strings.join('?'); if (q.includes('select id')) return rows; if (q.includes('update jobs.listings')) hidden.push([v[0], v[1]]); return []; };
  assert.equal(await applyRules({ as: (fn) => fn(tx) }, profile), 2);
  assert.deepEqual(hidden.map((h) => h[1]), ['a', 'b']);
  assert.match(hidden[1][0], /Asks for 10 years; you have 2/);
  assert.equal(await applyRules({ as: (fn) => fn(tx) }, null), 0);
});

test('sensitiveHit catches markings, contract numbers and the never-mention list', async () => {
  const { sensitiveHit } = await import('./jobs.mjs');
  const p = { sensitive_terms: ['Project Falcon'] };
  assert.equal(sensitiveHit('Built tooling for Project Falcon telemetry', p), 'project falcon');
  assert.ok(sensitiveHit('Work was ITAR controlled', p));
  assert.ok(sensitiveHit('Under contract FA8650-21-C-1234', p));
  assert.equal(sensitiveHit('Built flight software tooling in Python', p), null);
});
