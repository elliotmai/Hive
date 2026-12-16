alter table jobs.profile add column if not exists weights jsonb not null default '{}'::jsonb;
