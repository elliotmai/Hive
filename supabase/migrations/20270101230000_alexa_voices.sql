/*
 * Alexa voices: which Hive account a recognized Alexa voice (personId) acts as.
 *
 * "Alexa, ask ranch hive to link my voice": the Echo reads out a 6-digit code
 * (alexa_issue_code, service role only). The person types it into Hive
 * Settings while signed in (alexa_link). A spoken name alone links nothing, so
 * a guest can't claim someone else's account.
 *
 * Codes are single use, last 10 minutes, and a signed-in person gets 5 wrong
 * tries per 10 minutes. Household screens can't link. Nothing here is readable
 * by the API roles directly: only the functions below.
 */
create table brain.alexa_voices (
  voice_id   text primary key check (length(voice_id) between 10 and 300),
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index alexa_voices_user on brain.alexa_voices (user_id);

create table brain.alexa_codes (
  code_hash  text primary key,
  voice_id   text not null,
  expires_at timestamptz not null
);
create index alexa_codes_voice on brain.alexa_codes (voice_id);

create table brain.alexa_attempts (
  user_id uuid not null,
  at      timestamptz not null default now()
);
create index alexa_attempts_user on brain.alexa_attempts (user_id, at);

alter table brain.alexa_voices enable row level security;
alter table brain.alexa_codes enable row level security;
alter table brain.alexa_attempts enable row level security;
revoke all on brain.alexa_voices, brain.alexa_codes, brain.alexa_attempts from public, anon, authenticated;

/* The Echo asks for a code for the voice it just heard. Service role only. */
create function brain.alexa_issue_code(vid text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare c text; tries int := 0;
begin
  if length(coalesce(vid, '')) < 10 then raise exception 'no voice id'; end if;
  delete from brain.alexa_codes where expires_at < now() or voice_id = vid;
  loop
    c := lpad((abs((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint)) % 1000000)::text, 6, '0');
    begin
      insert into brain.alexa_codes (code_hash, voice_id, expires_at)
      values (encode(extensions.digest(c, 'sha256'), 'hex'), vid, now() + interval '10 minutes');
      return c;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 10 then raise exception 'could not make a code'; end if;
    end;
  end loop;
end $$;

/* Whose voice is this? Null when it isn't linked. Service role only. */
create function brain.alexa_voice_user(vid text) returns uuid
language sql stable security definer set search_path = '' as $$
  select user_id from brain.alexa_voices where voice_id = vid
$$;

/* "Forget my voice", said aloud: drops that one voice. Service role only. */
create function brain.alexa_forget_voice(vid text) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare n int;
begin
  delete from brain.alexa_voices where voice_id = vid;
  get diagnostics n = row_count;
  return n;
end $$;

/* Signed in, type the code the Echo read out: links that voice to you. */
create function brain.alexa_link(code text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare h text; v text; recent int;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = 'insufficient_privilege'; end if;
  if core.is_screen() then raise exception 'a screen can''t link a voice' using errcode = 'insufficient_privilege'; end if;
  delete from brain.alexa_attempts where at < now() - interval '1 day';
  select count(*) into recent from brain.alexa_attempts where user_id = auth.uid() and at > now() - interval '10 minutes';
  if recent >= 5 then raise exception 'too many tries, wait ten minutes' using errcode = 'insufficient_privilege'; end if;
  h := encode(extensions.digest(btrim(coalesce(code, '')), 'sha256'), 'hex');
  select voice_id into v from brain.alexa_codes where code_hash = h and expires_at > now();
  if v is null then
    -- Answer instead of raising: a raise would roll the counted try back too.
    insert into brain.alexa_attempts (user_id) values (auth.uid());
    return 'wrong';
  end if;
  delete from brain.alexa_codes where code_hash = h;
  insert into brain.alexa_voices (voice_id, user_id) values (v, auth.uid())
  on conflict (voice_id) do update set user_id = excluded.user_id, created_at = now();
  return 'linked';
end $$;

/* How many voices are linked to me. */
create function brain.alexa_my_voices() returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from brain.alexa_voices where user_id = auth.uid()
$$;

/* Unlink all of my voices. */
create function brain.alexa_unlink_mine() returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = 'insufficient_privilege'; end if;
  delete from brain.alexa_voices where user_id = auth.uid();
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function brain.alexa_issue_code(text), brain.alexa_voice_user(text), brain.alexa_forget_voice(text),
  brain.alexa_link(text), brain.alexa_my_voices(), brain.alexa_unlink_mine() from public, anon, authenticated;
grant execute on function brain.alexa_link(text), brain.alexa_my_voices(), brain.alexa_unlink_mine() to authenticated;
grant execute on function brain.alexa_issue_code(text), brain.alexa_voice_user(text), brain.alexa_forget_voice(text),
  brain.alexa_link(text), brain.alexa_my_voices(), brain.alexa_unlink_mine() to service_role;
