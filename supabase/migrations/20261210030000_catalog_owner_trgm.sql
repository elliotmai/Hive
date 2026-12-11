-- Owner search on the catalog. The herd graph (cattle-graph /graph) lists a herd
-- by part of an owner's name ("EASTVIEW MAINES"). Without an index that is a
-- sequential scan of 1.5M registrations (6.7 s measured); a trigram index makes
-- it a lookup. Additive and instantly reversible:
--   drop index catalog.registration_owner_trgm;
-- A plain CREATE INDEX blocks writes to catalog.registration while it builds
-- (the loader only; nothing reads through a lock), roughly a minute.
create index if not exists registration_owner_trgm
  on catalog.registration using gin (owner extensions.gin_trgm_ops);
