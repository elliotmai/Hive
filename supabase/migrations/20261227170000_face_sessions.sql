-- Face sign-ins on household screens (netlify/lib/faceSession.mjs).
-- A signed-in household screen may ask Hive's server for a member's session
-- when it recognizes their face. The face is matched on the tablet, so the
-- server can't check it: these sessions are recorded here and kept out of the
-- Journal, which always asks for a password.

create table if not exists core.face_sessions (
  session_id uuid primary key,
  user_id    uuid not null,
  screen_id  uuid not null,
  created_at timestamptz not null default now()
);
create index if not exists face_sessions_screen_recent on core.face_sessions (screen_id, created_at desc);
alter table core.face_sessions enable row level security; -- no policies: the service role only

-- Is this request's session one a face made? Read by Journal's policies below.
create or replace function core.is_face_session() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from core.face_sessions f
    where f.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
  );
$$;
revoke all on function core.is_face_session() from public;
grant execute on function core.is_face_session() to authenticated, anon;

-- Restrictive: applies on top of every other Journal policy.
drop policy if exists "no face sessions" on journal.docs;
create policy "no face sessions" on journal.docs as restrictive for all
  using (not core.is_face_session()) with check (not core.is_face_session());
drop policy if exists "no face sessions" on journal.imports;
create policy "no face sessions" on journal.imports as restrictive for all
  using (not core.is_face_session()) with check (not core.is_face_session());
