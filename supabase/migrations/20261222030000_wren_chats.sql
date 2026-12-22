/*
 * Wren living room transcripts (Eli, 2026-12-22: "save all transcripts so we can improve from it").
 *
 * Every message a person sends in the Living room and every reply (including the in-character
 * redirect) is saved here, so the household's Claudes can read them and improve the chat.
 * Wren's own loop never reads this table; only the connector's wren_chats tool does.
 *
 *  - brain.wren_chats: one row per message. role is 'person' or 'wren'. session groups one visit.
 *  - brain.save_wren_chat: the chat function (service role) saves a pair; secrets are redacted.
 *  - brain.key_wren_chats: Claude reads transcripts since a time through the connector.
 * The household can read its own rows (not screens); nobody else can.
 */
create table brain.wren_chats (
  id           bigint generated always as identity primary key,
  household_id uuid not null references core.households (id) on delete cascade,
  person_id    uuid not null references auth.users (id) on delete cascade,
  session      text not null check (char_length(session) between 1 and 80),
  at           timestamptz not null default now(),
  role         text not null check (role in ('person', 'wren')),
  text         text not null check (char_length(text) between 1 and 4000),
  redirected   boolean not null default false
);
create index wren_chats_at on brain.wren_chats (household_id, at desc);
create index wren_chats_session on brain.wren_chats (household_id, session, at);

alter table brain.wren_chats enable row level security;
create policy "see my household's wren chats" on brain.wren_chats for select to authenticated
  using (core.is_member(household_id) and not exists (
    select 1 from core.household_members m where m.household_id = brain.wren_chats.household_id and m.user_id = auth.uid() and m.role = 'screen'));
grant select on brain.wren_chats to authenticated;
grant all on brain.wren_chats to service_role;

/* Save one exchange: p = { person, session, message, reply, redirected }. Returns the number of rows saved. */
create function brain.save_wren_chat(p jsonb) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  who  uuid := (p ->> 'person')::uuid;
  hid  uuid := brain.home_of(who);
  sess text := left(coalesce(nullif(btrim(p ->> 'session'), ''), 'none'), 80);
  mine text := brain.clip_lines(p ->> 'message', 4000);
  hers text := brain.clip_lines(p ->> 'reply', 4000);
  n    integer := 0;
begin
  if who is null or hid is null then return 0; end if;
  if mine is not null then
    insert into brain.wren_chats (household_id, person_id, session, role, text) values (hid, who, sess, 'person', mine);
    n := n + 1;
  end if;
  if hers is not null then
    insert into brain.wren_chats (household_id, person_id, session, at, role, text, redirected)
    values (hid, who, sess, clock_timestamp(), 'wren', hers, coalesce((p ->> 'redirected')::boolean, false));
    n := n + 1;
  end if;
  return n;
end $$;

/* Transcripts since a time, oldest first (at most 200), with the person's name. */
create function brain.key_wren_chats(key_hash text, since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare hid uuid := brain.home_of(brain.key_user(key_hash));
begin
  return coalesce((select jsonb_agg(jsonb_build_object('at', r.at, 'session', r.session, 'who', case when r.role = 'wren' then 'Wren' else brain.person_name(r.person_id) end,
                     'role', r.role, 'text', r.text, 'redirected', r.redirected) order by r.at, r.id)
                   from (select * from brain.wren_chats c where c.household_id = hid and c.at > coalesce(since, 'epoch') order by c.at, c.id limit 200) r), '[]'::jsonb);
end $$;

revoke execute on function brain.save_wren_chat(jsonb), brain.key_wren_chats(text, timestamptz) from public, anon, authenticated;
grant execute on function brain.save_wren_chat(jsonb), brain.key_wren_chats(text, timestamptz) to service_role;
