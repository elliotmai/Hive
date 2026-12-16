-- Portal checks by the browser runner: when a portal was last visited and what came of it.
alter table jobs.vault add column if not exists checked_at timestamptz;
alter table jobs.vault add column if not exists check_note text check (length(check_note) <= 300);
grant update (checked_at, check_note) on jobs.vault to authenticated;
