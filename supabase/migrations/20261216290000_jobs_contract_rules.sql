-- Contract lane, experience cap and hidden-by-rules for Job Search.
alter table jobs.listings add column if not exists kind text not null default 'job' check (kind in ('job', 'contract'));
alter table jobs.listings drop constraint if exists listings_source_check;
alter table jobs.listings add constraint listings_source_check
  check (source in ('email', 'greenhouse', 'lever', 'ashby', 'manual', 'remotive', 'remoteok', 'adzuna', 'usajobs', 'serpapi', 'wwr', 'jobicy', 'himalayas'));
alter table jobs.profile add column if not exists years_experience int check (years_experience between 0 and 60);
alter table jobs.profile add column if not exists years_margin int not null default 2 check (years_margin between 0 and 20);
alter table jobs.profile add column if not exists years_auto boolean not null default true;
-- Skills the person says they know / can learn quickly / do not have, and skills Hive still wants to ask about.
alter table jobs.profile add column if not exists skills jsonb not null default '[]'::jsonb;
alter table jobs.profile add column if not exists skill_asks jsonb not null default '[]'::jsonb;
