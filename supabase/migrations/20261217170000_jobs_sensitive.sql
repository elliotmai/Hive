alter table jobs.profile add column if not exists sensitive_terms text[] not null default '{}';
