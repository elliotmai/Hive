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
grant select, insert, delete on core.face_sessions to service_role;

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

-- What a face session can't reach, enforced here rather than in a dashboard setting.
-- 1. Data: linked Google accounts, Finances (Gmail scan) and API tokens turn face sessions away too.
do $$
declare t text;
begin
  foreach t in array array['google.accounts', 'money.accounts', 'money.scans', 'money.marks', 'core.api_tokens', 'den.google_tokens'] loop
    if to_regclass(t) is not null then
      execute format('drop policy if exists "no face sessions" on %s', t);
      execute format('create policy "no face sessions" on %s as restrictive for all using (not core.is_face_session()) with check (not core.is_face_session())', t);
    end if;
  end loop;
end $$;

-- 2. Sign-in details: while someone's face session is live, their password, email and sign-in
-- methods can't be changed (the auth service can't say who asks, so nobody can, until it ends).
create or replace function core.hold_while_face_session() returns trigger
language plpgsql security definer set search_path = '' as $$
declare uid uuid := case when tg_table_name = 'users' then coalesce(new.id, old.id) else coalesce(new.user_id, old.user_id) end;
begin
  if exists (select 1 from core.face_sessions f join auth.sessions s on s.id = f.session_id where f.user_id = uid) then
    raise exception 'Sign-in details can''t be changed while a face sign-in is open. Try again later.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
revoke all on function core.hold_while_face_session() from public;

drop trigger if exists hold_sign_in_details on auth.users;
create trigger hold_sign_in_details before update of encrypted_password, email, phone, email_change, phone_change on auth.users
  for each row when (old.encrypted_password is distinct from new.encrypted_password or old.email is distinct from new.email
                     or old.phone is distinct from new.phone or old.email_change is distinct from new.email_change
                     or old.phone_change is distinct from new.phone_change)
  execute function core.hold_while_face_session();
drop trigger if exists hold_sign_in_methods on auth.identities;
create trigger hold_sign_in_methods before insert or delete on auth.identities
  for each row execute function core.hold_while_face_session();

-- 3. A face session lasts at most 12 hours: its sessions (and refresh tokens) are deleted every ten minutes.
create or replace function core.end_old_face_sessions() returns void
language sql security definer set search_path = '' as $$
  delete from auth.sessions s using core.face_sessions f where f.session_id = s.id and f.created_at < now() - interval '12 hours';
$$;
revoke all on function core.end_old_face_sessions() from public;
select cron.schedule('end-old-face-sessions', '*/10 * * * *', 'select core.end_old_face_sessions()');
