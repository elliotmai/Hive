alter table jobs.listings add column if not exists description text check (length(description) <= 12000);
