-- Job Search: an application nobody has answered in a while is assumed
-- rejected (kept apart from a real rejection), and comes back if they reply.
-- stale_days: 0 turns it off. assumed_from: the stage it was in, set only
-- while it is an assumed rejection.
alter table jobs.profile add column stale_days integer not null default 120 check (stale_days between 0 and 730);
alter table jobs.applications add column assumed_from text check (assumed_from in ('applied', 'received', 'screening', 'interview'));
