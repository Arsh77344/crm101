-- A competitor's own sitemap, the most useful free thing they publish.
-- Applied 15 December 2026.
--
-- advertools (MIT) reads a sitemap into a table in one call, and almost every
-- sitemap carries `lastmod` per URL. That gives, for nothing and with no key:
--   * how large their catalogue actually is
--   * their category taxonomy, in their own words
--   * when each piece appeared -- launch cadence, measured rather than guessed,
--     and the thing to line up against the festival calendar
--   * their URL vocabulary, which is what they expect to be searched for
create table if not exists competitor_catalogue (
  entry_id      uuid primary key default gen_random_uuid(),
  competitor_id uuid not null references competitors (competitor_id) on delete cascade,
  url           text not null,
  kind          text not null default 'page',
  title         text,
  -- The sitemap's own date for this URL. Theirs, not ours.
  lastmod       date,
  -- Ours: when this URL first appeared in a sitemap we read. Kept apart
  -- because a sitemap's lastmod moves when a page is merely edited.
  first_seen    date not null default current_date,
  last_seen     date not null default current_date,
  gone          boolean not null default false,
  created_at    timestamptz not null default now()
);

create unique index if not exists competitor_catalogue_url_idx
  on competitor_catalogue (competitor_id, url);
create index if not exists competitor_catalogue_kind_idx
  on competitor_catalogue (competitor_id, kind, lastmod desc);

create or replace view competitor_cadence as
select competitor_id, kind, date_trunc('month', lastmod)::date as month, count(*) as added
from competitor_catalogue
where lastmod is not null
group by competitor_id, kind, date_trunc('month', lastmod);

alter table competitor_catalogue enable row level security;
create policy competitor_catalogue_rw on competitor_catalogue
  for all to authenticated using (true) with check (true);
