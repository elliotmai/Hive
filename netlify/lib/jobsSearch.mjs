/*
 * Job Search: job search sites with a public API, read for the titles and
 * places in the person's Profile. Sources that need a key stay off until the
 * key is in the environment; sourceStatus() says which are on. Indeed has no
 * open API and LinkedIn forbids scraping, so those only arrive as alert emails.
 */

export const SOURCES = [
  { id: 'remotive', name: 'Remotive', keys: [], remote: true, note: 'Remote jobs. Free, no sign-up.' },
  { id: 'remoteok', name: 'Remote OK', keys: [], remote: true, note: 'Remote jobs. Free, no sign-up.' },
  { id: 'wwr', name: 'We Work Remotely', keys: [], remote: true, contract: true, note: 'Contract and freelance roles from its public feeds. Free, no sign-up.' },
  { id: 'jobicy', name: 'Jobicy', keys: [], remote: true, contract: true, note: 'Contract and freelance roles from its public API. Free; cards credit Jobicy and link to the original.' },
  { id: 'himalayas', name: 'Himalayas', keys: [], remote: true, contract: true, note: 'Contractor roles with pay when posted, from its public API. Free, no sign-up.' },
  { id: 'adzuna', name: 'Adzuna', keys: ['ADZUNA_APP_ID', 'ADZUNA_APP_KEY'], note: 'Many US job boards in one. Free key from developer.adzuna.com.' },
  { id: 'usajobs', name: 'USAJobs', keys: ['USAJOBS_KEY', 'USAJOBS_CONTACT'], note: 'Federal jobs, NASA included. Free key from developer.usajobs.gov.' },
  { id: 'serpapi', name: 'Google Jobs', keys: ['SERPAPI_KEY'], note: 'Google’s job listings through SerpApi. Small free tier, then paid.' },
];

export const SOURCE_IDS = SOURCES.map((s) => s.id);
export const sourceName = (id) => SOURCES.find((s) => s.id === id)?.name || id;

const has = (s, env) => s.keys.every((k) => !!env[k]);

/** [{ id, name, note, on, needs }] for Settings; names of missing keys, never the keys. */
export const sourceStatus = (env = process.env) =>
  SOURCES.map((s) => ({ id: s.id, name: s.name, note: s.note, on: has(s, env), needs: s.keys.filter((k) => !env[k]) }));

const text = (html, n = 1200) => String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&amp;|&#39;|&quot;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const money = (lo, hi) => {
  const f = (n) => `$${Math.round(Number(n)).toLocaleString('en-US')}`;
  if (lo && hi && lo !== hi) return `${f(lo)} to ${f(hi)}`;
  return lo || hi ? f(lo || hi) : null;
};

async function get(f, url, headers = {}) {
  try {
    const res = await f(url, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(9000) });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

const q = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')).toString();

const CONTRACT = /\b(contract(?:or)?|freelance|1099|c2c|corp[- ]to[- ]corp)\b/i;
const rate = (lo, hi, period, cur = 'USD') => {
  const m = money(lo, hi);
  if (!m) return null;
  const per = /hour/i.test(period || '') ? '/hour' : /day/i.test(period || '') ? '/day' : /month/i.test(period || '') ? '/month' : /week/i.test(period || '') ? '/week' : '/year';
  return `${m}${per}${cur && cur !== 'USD' ? ` ${cur}` : ''}`;
};
const tag = (xml, name) => { const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(xml); return m ? m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '') : ''; };
const decode = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const rateIn = (t) => (/\$\s?\d[\d,]*(?:\.\d+)?\s?(?:k)?\s?(?:-|–|to)?\s?\$?\s?\d*[\d,]*\s?(?:\/|per)\s?(?:hr|hour|day|week|month|year|yr)/i.exec(t) || [null])[0];

const READERS = {
  async wwr({ f }) {
    const out = [];
    for (const cat of ['remote-programming-jobs', 'remote-full-stack-programming-jobs', 'remote-back-end-programming-jobs', 'remote-front-end-programming-jobs']) {
      let xml = '';
      try { const res = await f(`https://weworkremotely.com/categories/${cat}.rss`, { headers: { accept: 'application/rss+xml' }, signal: AbortSignal.timeout(9000) }); xml = res.ok ? await res.text() : ''; } catch { xml = ''; }
      for (const it of xml.split('<item>').slice(1)) {
        const body = decode(tag(it, 'description'));
        const full = `${decode(tag(it, 'title'))} ${text(body, 3000)}`;
        if (!CONTRACT.test(full)) continue;
        const [co, ...rest] = decode(tag(it, 'title')).split(': ');
        out.push({ title: rest.join(': ') || co, company: rest.length ? co : 'Unknown', location: decode(tag(it, 'region')) || 'Remote', url: tag(it, 'link').trim(), salary_text: rateIn(full), summary: text(body), description: text(body, 9000), posted_on: new Date(tag(it, 'pubDate') || 0).toISOString().slice(0, 10), kind: 'contract' });
      }
    }
    return out;
  },
  async jobicy({ f, titles }) {
    const out = [];
    for (const t of titles.slice(0, 3)) {
      const j = await get(f, `https://jobicy.com/api/v2/remote-jobs?${q({ count: 50, tag: t })}`);
      for (const r of j?.jobs || []) {
        if (!/contract|freelance/i.test(`${[].concat(r.jobType || []).join(' ')} ${r.jobTitle}`)) continue;
        out.push({ title: r.jobTitle, company: r.companyName, location: r.jobGeo || 'Remote', url: r.url, salary_text: rate(r.salaryMin, r.salaryMax, r.salaryPeriod, r.salaryCurrency), summary: text(r.jobExcerpt), description: text(r.jobDescription, 9000), posted_on: String(r.pubDate || '').slice(0, 10), kind: 'contract' });
      }
    }
    return out;
  },
  async himalayas({ f }) {
    const out = [];
    let cursor = '';
    for (let i = 0; i < 4; i++) {
      const j = await get(f, `https://himalayas.app/jobs/api?${q({ limit: 100, cursor })}`);
      for (const r of j?.jobs || []) {
        if (!/contract|freelance/i.test(r.employmentType || '')) continue;
        out.push({ title: r.title, company: r.companyName, location: [].concat(r.locationRestrictions || []).join(', ') || 'Remote', url: r.applicationLink || r.guid, salary_text: rate(r.minSalary, r.maxSalary, r.salaryPeriod, r.currency), summary: text(r.excerpt), description: text(r.description, 9000), posted_on: r.pubDate ? new Date(Number(r.pubDate) * 1000).toISOString().slice(0, 10) : null, kind: 'contract' });
      }
      cursor = j?.nextCursor || '';
      if (!cursor) break;
    }
    return out;
  },
  async remotive({ f, titles }) {
    const out = [];
    for (const t of titles.slice(0, 2)) {
      const j = await get(f, `https://remotive.com/api/remote-jobs?${q({ search: t, limit: 25 })}`);
      for (const r of j?.jobs || []) out.push({ title: r.title, company: r.company_name, location: r.candidate_required_location || 'Remote', url: r.url, salary_text: r.salary, summary: text(r.description), description: text(r.description, 9000), posted_on: r.publication_date?.slice(0, 10), kind: /contract|freelance/i.test(r.job_type || '') ? 'contract' : 'job' });
    }
    return out;
  },
  async remoteok({ f }) {
    const j = await get(f, 'https://remoteok.com/api');
    return (Array.isArray(j) ? j.slice(1) : []).map((r) => ({
      title: r.position, company: r.company, location: r.location || 'Remote', url: r.url,
      salary_text: money(r.salary_min, r.salary_max), summary: text(`${(r.tags || []).join(' ')} ${r.description}`), description: text(`${(r.tags || []).join(' ')} ${r.description}`, 9000), posted_on: r.date?.slice(0, 10), kind: (r.tags || []).some((t) => /contract|freelance/i.test(t)) ? 'contract' : 'job',
    }));
  },
  async adzuna({ f, titles, places, env }) {
    const out = [];
    for (const t of titles.slice(0, 3)) for (const p of places.slice(0, 2)) {
      const j = await get(f, `https://api.adzuna.com/v1/api/jobs/us/search/1?${q({ app_id: env.ADZUNA_APP_ID, app_key: env.ADZUNA_APP_KEY, results_per_page: 25, what: t, where: p || undefined, sort_by: 'date' })}`);
      for (const r of j?.results || []) out.push({ title: r.title, company: r.company?.display_name, location: r.location?.display_name, url: r.redirect_url, salary_text: money(r.salary_min, r.salary_max), summary: text(r.description), posted_on: r.created?.slice(0, 10) });
    }
    return out;
  },
  async usajobs({ f, titles, places, env }) {
    const out = [];
    const headers = { Host: 'data.usajobs.gov', 'User-Agent': env.USAJOBS_CONTACT, 'Authorization-Key': env.USAJOBS_KEY };
    for (const t of titles.slice(0, 5)) for (const p of places.slice(0, 2)) {
      const j = await get(f, `https://data.usajobs.gov/api/search?${q({ Keyword: t, LocationName: p || undefined, ResultsPerPage: 25 })}`, headers);
      for (const it of j?.SearchResult?.SearchResultItems || []) {
        const d = it.MatchedObjectDescriptor || {};
        const pay = d.PositionRemuneration?.[0];
        out.push({ title: d.PositionTitle, company: d.OrganizationName, location: d.PositionLocationDisplay, url: d.PositionURI, salary_text: pay ? money(pay.MinimumRange, pay.MaximumRange) : null, summary: text(d.UserArea?.Details?.JobSummary), description: text(`${d.UserArea?.Details?.JobSummary || ''} Qualifications: ${d.QualificationSummary || ''} Duties: ${(d.UserArea?.Details?.MajorDuties || []).join(' ')} Requirements: ${d.UserArea?.Details?.Requirements || ''}`, 9000), posted_on: d.PublicationStartDate?.slice(0, 10) });
      }
    }
    return out;
  },
  async serpapi({ f, titles, places, env }) {
    const out = [];
    for (const t of titles.slice(0, 2)) for (const p of places.slice(0, 1)) {
      const j = await get(f, `https://serpapi.com/search.json?${q({ engine: 'google_jobs', q: p ? `${t} ${p}` : t, api_key: env.SERPAPI_KEY })}`);
      for (const r of j?.jobs_results || []) out.push({ title: r.title, company: r.company_name, location: r.location, url: r.apply_options?.[0]?.link || r.share_link, salary_text: r.detected_extensions?.salary, summary: text(r.description), description: text(`${r.description || ''} ${(r.job_highlights || []).map((h) => `${h.title}: ${(h.items || []).join(' ')}`).join(' ')}`, 9000) });
    }
    return out;
  },
};

/**
 * Search every source that is on. `clean(raw, sourceId)` and `keep(listing)` come from
 * jobs.mjs (so this file needs no import back). Returns { listings, used: [ids that answered] }.
 */
export async function searchSources(profile, { f = fetch, env = process.env, clean, keep = () => true, perSource = 40, total = 200 } = {}) {
  const titles = (profile.titles || []).length ? profile.titles : (profile.fields || []);
  if (!titles.length) return { listings: [], used: [] };
  const places = (profile.locations || []).length ? profile.locations : [''];
  const used = [], listings = [], seen = new Set(), report = [];
  for (const s of SOURCES) {
    if (!has(s, env)) continue;
    if (s.remote && profile.remote === 'onsite') continue;
    let raw = [];
    let error = '';
    try { raw = await READERS[s.id]({ f, titles, places, env }); } catch (e) { raw = []; error = String(e?.message || e).slice(0, 80); }
    let n = 0;
    for (const r of raw) {
      const l = clean(r, s.id);
      if (!l || seen.has(l.dedupe_key) || !keep(l)) continue;
      seen.add(l.dedupe_key);
      listings.push(l);
      if (++n >= perSource) break;
    }
    if (raw.length) used.push(s.id);
    report.push({ id: s.id, raw: raw.length, kept: n, ...(error ? { error } : {}) });
    if (listings.length >= total) break;
  }
  return { listings: listings.slice(0, total), used, report };
}
