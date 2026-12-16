-- Job Search resumes: the person's own resume files (the pool of their real
-- experience, and the formatting templates) and the tailored resumes built
-- from them for one role each. The file bytes are base64 text, capped small
-- (a resume is well under 1 MB). Same rule as the rest of schema jobs: one
-- person's own, row security as them, never in Hive Brain.
create table jobs.files (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind           text not null check (kind in ('resume', 'tailored')),
  name           text not null check (length(name) between 1 and 200),
  mime           text not null check (length(mime) <= 120),
  bytes_b64      text not null check (length(bytes_b64) <= 5000000),
  text_content   text not null default '' check (length(text_content) <= 60000),
  -- reading: a PDF being transcribed. ready: usable. failed: see error.
  status         text not null default 'ready' check (status in ('reading', 'ready', 'failed')),
  error          text check (length(error) <= 300),
  application_id uuid references jobs.applications (id) on delete cascade,
  created_at     timestamptz not null default now()
);
create index files_mine on jobs.files (user_id, kind, created_at desc);
alter table jobs.files enable row level security;
create policy "my files" on jobs.files for all to authenticated
  using (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (user_id = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);
grant select, insert, delete, update (text_content, status, error) on jobs.files to authenticated;
grant all on jobs.files to service_role;

-- The job description (pasted, or read from the posting) and the state of the
-- tailored resume for an application: { status, file, changes, matched, missing, notes, error, at }.
alter table jobs.applications add column description text check (length(description) <= 20000);
alter table jobs.applications add column tailor jsonb;
grant update (description, tailor) on jobs.applications to authenticated;
