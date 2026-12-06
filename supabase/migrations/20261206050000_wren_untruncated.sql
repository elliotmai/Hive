/*
 * Wren's writing is stored and shown whole.
 *
 * Four places cut it short:
 *  - brain.knowledge.body stopped at 20,000 characters (a day's journal or notebook that grew past it lost its newest lines),
 *  - brain.workshop_log.text stopped at 4,000,
 *  - a bench idea's pitch stopped at 400,
 *  - the connector's search showed only the first 600 characters of a fact.
 * The limits move to 100,000 / 20,000 / 4,000 / 2,000. Functions are patched in place from their live definitions, and the
 * migration stops loudly if a text it expects to change is not there (so a half-applied cut can never hide).
 */
alter table brain.knowledge drop constraint knowledge_body_check;
alter table brain.knowledge add constraint knowledge_body_check check (char_length(body) between 1 and 100000);
alter table brain.workshop_log drop constraint workshop_log_text_check;
alter table brain.workshop_log add constraint workshop_log_text_check check (char_length(text) between 1 and 20000);
alter table brain.workshop drop constraint workshop_pitch_check;
alter table brain.workshop add constraint workshop_pitch_check check (char_length(pitch) <= 4000);

do $$
declare
  spec text[][] := array[
    ['brain.learn(uuid, uuid, uuid, text, jsonb)', 'brain.clip_body(k ->> ''body'', 20000)', 'brain.clip_body(k ->> ''body'', 100000)'],
    ['brain.key_workshop_log(text, jsonb)', 'brain.clip_body(e ->> ''text'', 4000)', 'brain.clip_body(e ->> ''text'', 20000)'],
    ['brain.key_workshop_post(text, jsonb)', ', 400)', ', 4000)'],
    ['brain.key_search(text, text, integer)', 'left(k.body, 600)', 'left(k.body, 2000)']
  ];
  i integer; def text; fixed text;
begin
  for i in 1 .. array_length(spec, 1) loop
    def := pg_get_functiondef(spec[i][1]::regprocedure);
    fixed := replace(def, spec[i][2], spec[i][3]);
    if fixed = def then raise exception 'expected % in %', spec[i][2], spec[i][1]; end if;
    execute fixed;
  end loop;
end $$;
