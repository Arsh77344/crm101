-- Who else is selling the same story, and what is working for them.
--
-- Four tables, because the question has four different shapes and collapsing
-- them into one wide table is how a competitor tracker turns into a scrapbook:
--
--   competitors        who they are and why they are on the list
--   competitor_scans   one reading of one page at one moment, machine-fetched
--   competitor_terms   the words that reading found, and where they sat
--   competitor_notes   what a person observed, with the date they observed it
--
-- The split that matters is the last one. A scan is repeatable and can be
-- re-run; a note cannot. The Meta Ad Library API will not return Indian
-- commercial ads -- only EU and UK delivery is queryable -- so every ad
-- observation in this workspace is a person looking at a public page on a date.
-- Storing that in the same table as a machine fetch would make a hand-typed
-- observation indistinguishable from a measurement six months from now.

create table if not exists competitors (
  competitor_id uuid primary key default gen_random_uuid(),
  name          text not null,
  site          text,

  -- Textile | Jewellery | Multi-category. What they sell, not how they sell it.
  segment       text not null default 'Textile',

  -- How they relate to us, which is the field that decides whether a finding
  -- is worth acting on:
  --   Rival       -- same claim, same buyer. Their moves are ours to answer.
  --   Reference   -- further up than us. Studied, not answered.
  --   Volume      -- below us on price, above us on reach. They own the
  --                  search terms, and they are why a keyword gap exists.
  tier          text not null default 'Rival',

  -- Their claim in one line, and where that line came from. A positioning note
  -- with no source is an opinion that will read as a fact in three months.
  positioning   text,
  source_url    text,

  why_watch     text,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  created_by    uuid references auth.users (id)
);

create unique index if not exists competitors_name_idx on competitors (lower(name));
create index if not exists competitors_tier_idx on competitors (tier, segment) where active;

-- One fetch of one page. Kept per fetch rather than overwritten, so a change in
-- how a brand describes itself is visible as a change rather than only ever as
-- a current state.
create table if not exists competitor_scans (
  scan_id       uuid primary key default gen_random_uuid(),
  competitor_id uuid not null references competitors (competitor_id) on delete cascade,
  url           text not null,

  -- Home | Collection | Product | Journal. What kind of page was read, because
  -- the vocabulary on a product page and on an about page are different finds.
  page_kind     text not null default 'Home',

  http_status   int,
  title         text,
  meta_description text,
  canonical     text,
  og_title      text,
  og_description text,
  h1            text[],
  h2            text[],
  -- schema.org types declared in the markup. A brand running Product and Offer
  -- structured data is doing SEO on purpose; one running none is not.
  schema_types  text[],
  word_count    int,
  error         text,
  fetched_at    timestamptz not null default now()
);

create index if not exists competitor_scans_who_idx on competitor_scans (competitor_id, fetched_at desc);

-- The words a scan found, and where they sat. Placement is the whole point:
-- a term in the title is a target, the same term in the body is just prose.
create table if not exists competitor_terms (
  term_id       uuid primary key default gen_random_uuid(),
  competitor_id uuid not null references competitors (competitor_id) on delete cascade,
  scan_id       uuid not null references competitor_scans (scan_id) on delete cascade,
  term          text not null,
  -- title | meta | h1 | h2 | alt | body
  placement     text not null,
  hits          int not null default 1,
  -- A term that is a craft word rather than a commerce word. These are the ones
  -- worth harvesting into the launch vocabulary, and the ones a keyword report
  -- should not drown in 'shop', 'new' and 'sale'.
  craft         boolean not null default false
);

create index if not exists competitor_terms_scan_idx on competitor_terms (scan_id);
create index if not exists competitor_terms_term_idx on competitor_terms (lower(term), placement);
create index if not exists competitor_terms_craft_idx on competitor_terms (competitor_id) where craft;

-- What a person saw, on a date. Never machine-written.
create table if not exists competitor_notes (
  note_id       uuid primary key default gen_random_uuid(),
  competitor_id uuid not null references competitors (competitor_id) on delete cascade,
  -- Ad | Press | Stockist | Launch | Price | Social | Other
  kind          text not null default 'Other',
  observed_on   date not null default current_date,
  body          text not null,
  source_url    text,
  created_at    timestamptz not null default now(),
  created_by    uuid references auth.users (id)
);

create index if not exists competitor_notes_who_idx on competitor_notes (competitor_id, observed_on desc);

alter table competitors      enable row level security;
alter table competitor_scans enable row level security;
alter table competitor_terms enable row level security;
alter table competitor_notes enable row level security;

create policy competitors_rw on competitors
  for all to authenticated using (true) with check (true);
create policy competitor_scans_rw on competitor_scans
  for all to authenticated using (true) with check (true);
create policy competitor_terms_rw on competitor_terms
  for all to authenticated using (true) with check (true);
create policy competitor_notes_rw on competitor_notes
  for all to authenticated using (true) with check (true);

-- The starting set is in 0018_competitors_seed.sql, applied 14 December 2026:
-- eleven brands researched across textile and jewellery, each with the source
-- its positioning line came from. `site` is filled only where the address is
-- known rather than guessed -- a wrong address comes back as a failed scan,
-- which is recoverable, and the first scan is what confirms the rest.
