alter table jobs.profile add column if not exists words_avoid text[] not null default '{}' check (cardinality(words_avoid) <= 60);
