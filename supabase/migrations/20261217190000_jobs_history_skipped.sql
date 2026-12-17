alter table jobs.work_history add column if not exists skipped boolean not null default false;
alter table jobs.work_history drop constraint if exists work_history_line_check;
alter table jobs.work_history add constraint work_history_line_check check (length(line) between 0 and 600);
