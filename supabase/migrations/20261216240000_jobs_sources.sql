alter table jobs.listings drop constraint if exists listings_source_check;
alter table jobs.listings add constraint listings_source_check
  check (source in ('email', 'greenhouse', 'lever', 'ashby', 'manual', 'remotive', 'remoteok', 'adzuna', 'usajobs', 'serpapi'));
