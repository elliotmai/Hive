-- The 10-minute Wander calendar sync runs as hive_actor, which could run calendar_sync_people()
-- but not reach the schema ("permission denied for schema wander"). Applied to prod and dev 2026-12-29.
grant usage on schema wander to hive_actor;
