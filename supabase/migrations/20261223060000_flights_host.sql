-- Flight Watch: who is being visited. '' = nobody, 'me' = the owner of the watch, or a first name.
-- Their calendar is checked too, so a chance never lands while the host is out of town.
alter table flights.watches add column if not exists host text not null default '';
