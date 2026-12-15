-- Categories, and the ads themselves. Applied 15 December 2026.
--
-- Two lessons taken from meta-ads-competitor-tracker (MIT), which solves this
-- properly:
--
-- 1. The Ad Library shows only what is LIVE TODAY. The moment a competitor
--    switches an ad off it leaves the library, and its media links expire with
--    it. So an ad that is not recorded when it is seen is gone for good, and a
--    one-off look is worth almost nothing. Collection has to accumulate.
--
-- 2. You cannot see their spend, their clicks or their conversions -- but you
--    can see how long an ad has been running, and nobody pays to keep an ad up
--    for sixty days by accident. Time on air is the best public signal that an
--    ad works. It is the whole reason the ads table exists.

create table if not exists categories (
  category_id uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name        text not null,
  sort_order  int  not null default 100,
  active      boolean not null default true
);

insert into categories (slug, name, sort_order) values
  ('clothing',  'Clothing',  10),
  ('jewellery', 'Jewellery', 20),
  ('home',      'Home',      30),
  ('accessories','Accessories', 40)
on conflict (slug) do nothing;

-- A join rather than a column: 'Multi-category' as one value could not answer
-- "show me everyone in jewellery", which is the question the switcher asks.
create table if not exists competitor_categories (
  competitor_id uuid not null references competitors (competitor_id) on delete cascade,
  category_id   uuid not null references categories (category_id) on delete cascade,
  primary key (competitor_id, category_id)
);

insert into competitor_categories (competitor_id, category_id)
select c.competitor_id, k.category_id
from competitors c
join categories k on (
      (c.segment = 'Textile'        and k.slug = 'clothing')
   or (c.segment = 'Jewellery'      and k.slug = 'jewellery')
   or (c.segment = 'Multi-category' and k.slug in ('clothing','jewellery'))
)
on conflict do nothing;

create table if not exists competitor_ads (
  ad_id         uuid primary key default gen_random_uuid(),
  competitor_id uuid not null references competitors (competitor_id) on delete cascade,
  archive_id    text,
  platform      text not null default 'Meta',
  -- The advertiser Page the ad ran from. NOT an ad account: an ad account
  -- (act_...) is private to its owner and is not trackable from the public
  -- library at all, and conflating the two is the standard mistake here.
  page_name     text,
  -- IMAGE | VIDEO | CAROUSEL | DCO | DPA | SEARCH | DISPLAY. The same ad
  -- returned in several aspect ratios is one ad in several formats, not a
  -- carousel, and counting those separately inflates every total built on it.
  display_format text,
  collation_id  text,
  headline      text,
  body          text,
  cta           text,
  -- Fear/Loss | Outcome | Question | Social proof | Contrarian | Empathy |
  -- Product-led, from the competitor-ad-intelligence skill (MIT).
  hook          text,
  landing_url   text,
  -- The destination with utm, fbclid and the fragment stripped. Ads pointing
  -- at the same canonical destination are one offer, and which offer carries
  -- the most ads is the clearest thing a competitor tells you.
  landing_canonical text,
  countries     text[],
  source        text not null default 'browser',
  note          text,
  first_seen    date not null default current_date,
  last_seen     date not null default current_date,
  still_running boolean not null default true,
  created_at    timestamptz not null default now(),
  created_by    uuid references auth.users (id)
);

create unique index if not exists competitor_ads_archive_idx
  on competitor_ads (platform, archive_id) where archive_id is not null;
create index if not exists competitor_ads_who_idx on competitor_ads (competitor_id, last_seen desc);
create index if not exists competitor_ads_offer_idx on competitor_ads (landing_canonical)
  where landing_canonical is not null;

-- An immutable record that an ad was seen on a given day. The basis of the time
-- series: first_seen and last_seen above are a summary of these, and without
-- them "still running" is just a claim nobody can check.
create table if not exists ad_appearances (
  appearance_id uuid primary key default gen_random_uuid(),
  ad_id         uuid not null references competitor_ads (ad_id) on delete cascade,
  seen_on       date not null default current_date,
  still_running boolean not null default true,
  source        text not null default 'browser'
);

create unique index if not exists ad_appearances_once_idx on ad_appearances (ad_id, seen_on);

-- Time on air, and the ladder it sits on. A view, not a stored column, because
-- a stored duration is wrong by one the day after it is written. Thresholds
-- verified against the deployed view at every boundary: 7 New, 8 Testing,
-- 29 Testing, 30 Winner, 59 Winner, 60 Gold, 89 Gold, 90 Evergreen, and a
-- negative span clamps to New.
create or replace view ad_performance as
select
  a.*,
  greatest(0, (coalesce(a.last_seen, current_date) - a.first_seen)) as duration_days,
  case
    when greatest(0, (coalesce(a.last_seen, current_date) - a.first_seen)) >= 90 then 'Evergreen'
    when greatest(0, (coalesce(a.last_seen, current_date) - a.first_seen)) >= 60 then 'Gold'
    when greatest(0, (coalesce(a.last_seen, current_date) - a.first_seen)) >= 30 then 'Winner'
    when greatest(0, (coalesce(a.last_seen, current_date) - a.first_seen)) >= 8  then 'Testing'
    else 'New'
  end as tier,
  (select count(*) from ad_appearances ap where ap.ad_id = a.ad_id) as times_seen
from competitor_ads a;

alter table categories            enable row level security;
alter table competitor_categories enable row level security;
alter table competitor_ads        enable row level security;
alter table ad_appearances        enable row level security;

create policy categories_rw on categories
  for all to authenticated using (true) with check (true);
create policy competitor_categories_rw on competitor_categories
  for all to authenticated using (true) with check (true);
create policy competitor_ads_rw on competitor_ads
  for all to authenticated using (true) with check (true);
create policy ad_appearances_rw on ad_appearances
  for all to authenticated using (true) with check (true);
