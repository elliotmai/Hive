alter table jobs.profile add column if not exists companies_found jsonb not null default '[]'::jsonb;
alter table jobs.profile add column if not exists companies_found_at timestamptz;
