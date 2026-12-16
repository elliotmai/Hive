-- One Google Tasks sync at a time per account. Two syncs running together
-- (a batch of new tasks, plus the page's own sync) each sent the same new tasks
-- to Google, so every task appeared several times. A sync now takes this lock
-- first; a lock older than a minute is treated as abandoned.
alter table google.accounts add column if not exists tasks_syncing_at timestamptz;
grant update (tasks_syncing_at) on google.accounts to authenticated;
