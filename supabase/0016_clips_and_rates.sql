-- Motion, and what a generation costs.
--
-- Two tables that answer two questions nothing could answer before: what video
-- the brand has made, and what any of it cost.
--
-- The design decision worth recording: a clip's first frame is a photograph
-- that already exists in the catalogue, not a prompt. Every fidelity problem in
-- this project has come from a model inventing a garment, and a real photograph
-- as frame one removes that question entirely -- the cloth in the clip is the
-- cloth in the parcel because it is literally the same pixels. `source_image_id`
-- is therefore not optional bookkeeping; it is the guarantee.

create table if not exists clips (
  clip_id      uuid primary key default gen_random_uuid(),
  -- Reel | Editorial | Ad. What the clip is for, which decides its shape,
  -- its length and which model is worth spending on it.
  purpose      text not null default 'Reel',

  -- Where it came from. A clip usually answers a post the social agent planned,
  -- which is how a scheduled reel stops being something the owner has to shoot.
  product_id   uuid references products (product_id),
  post_id      uuid references campaign_posts (post_id),
  campaign_id  uuid references campaigns (campaign_id),
  look_id      uuid references looks (look_id),

  -- The first frame. An image row, so the clip can always be traced back to the
  -- photograph it was built from and whether that photograph passed the check.
  source_image_id uuid references product_images (image_id),
  source_url   text not null,

  -- What was asked for.
  model        text not null,
  prompt       text,
  seconds      int,
  resolution   text,
  aspect       text,

  -- The provider's own job. Video generation is asynchronous everywhere, so the
  -- request id and the status url are kept rather than a result being waited on.
  provider     text not null default 'higgsfield',
  job_id       text,
  status_url   text,
  -- Queued | Running | Ready | Failed
  status       text not null default 'Queued',
  error        text,

  -- The result. `video_url` is the provider's, which generally expires;
  -- `public_url` is ours, after the clip has been copied into storage. Keeping
  -- only the provider's url is how a library quietly empties itself.
  video_url    text,
  storage_path text,
  public_url   text,
  bytes        bigint,

  -- What it was billed for. Video is priced per second of output, so the
  -- seconds actually produced are the billable quantity, not the seconds asked.
  billed_seconds numeric,

  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid references auth.users (id)
);

create index if not exists clips_status_idx  on clips (status, created_at desc);
create index if not exists clips_product_idx on clips (product_id);
create index if not exists clips_post_idx    on clips (post_id);

-- What a unit of a model costs, as published, on a date, with where it was read.
--
-- Deliberately not hardcoded in the app. Gemini has no usage or cost endpoint an
-- API key can call and Higgsfield's rates move, so every money figure in this
-- workspace is usage multiplied by a published rate -- and a published rate that
-- does not carry its date and its source is indistinguishable from a guess.
create table if not exists model_rates (
  rate_id    uuid primary key default gen_random_uuid(),
  provider   text not null,
  model      text not null,
  -- per_million_in | per_million_out | per_image | per_second
  unit       text not null,
  amount     numeric not null,
  currency   text not null default 'USD',
  -- Video rates differ by resolution; token rates do not.
  resolution text,
  note       text,
  source_url text,
  taken_on   date not null default current_date,
  active     boolean not null default true
);

create unique index if not exists model_rates_one_idx
  on model_rates (provider, model, unit, coalesce(resolution, ''))
  where active;

alter table clips       enable row level security;
alter table model_rates enable row level security;

create policy clips_rw on clips
  for all to authenticated using (true) with check (true);
create policy model_rates_rw on model_rates
  for all to authenticated using (true) with check (true);

-- Higgsfield API rates, read 13 December 2026 from third-party pricing
-- write-ups. Seeded only where a dollar-per-second API figure was actually
-- confirmed: no rate is invented, and a model with no row here shows as
-- unpriced on the usage page rather than as free.
--
-- Note the spread. A five-second clip runs from about $0.36 to about $4.45
-- depending only on the model and resolution, so the model dropdown is the
-- single biggest cost control in this workspace.
insert into model_rates (provider, model, unit, amount, currency, resolution, note, source_url, taken_on)
values
 ('higgsfield','seedance_2_5','per_second',0.1177,'USD','480p','Standard self-serve API rate.','https://aliteq.com/cheaper-way-to-use-higgsfield','2026-12-13'),
 ('higgsfield','seedance_2_5','per_second',0.2647,'USD','720p','Standard self-serve API rate.','https://aliteq.com/cheaper-way-to-use-higgsfield','2026-12-13'),
 ('higgsfield','seedance_2_5','per_second',0.6518,'USD','1080p','Standard self-serve API rate.','https://aliteq.com/cheaper-way-to-use-higgsfield','2026-12-13'),
 ('higgsfield','seedance_2_0','per_second',0.0804,'USD','480p','Standard self-serve API rate.','https://aliteq.com/cheaper-way-to-use-higgsfield','2026-12-13'),
 ('higgsfield','seedance_2_0','per_second',0.1735,'USD','720p','Standard self-serve API rate.','https://aliteq.com/cheaper-way-to-use-higgsfield','2026-12-13'),
 ('higgsfield','seedance_2_0','per_second',0.4293,'USD','1080p','Standard self-serve API rate.','https://aliteq.com/cheaper-way-to-use-higgsfield','2026-12-13'),
 ('higgsfield','seedance_2_0','per_second',0.8907,'USD','4k','Standard self-serve API rate.','https://aliteq.com/cheaper-way-to-use-higgsfield','2026-12-13'),
 ('higgsfield','kling4_0','per_second',0.1257,'USD','720p','Derived: about $0.63 for a 5s clip.','https://magichour.ai/blog/higgsfield-ai-review','2026-12-13'),
 ('higgsfield','kling4_0','per_second',0.1879,'USD','1080p','Derived: about $0.94 for a 5s clip.','https://magichour.ai/blog/higgsfield-ai-review','2026-12-13'),
 ('higgsfield','kling3_0','per_second',0.0714,'USD',null,'FLOOR RATE, not resolution-specific: reported as "Kling 3.0 from $0.0714". Confirm against Higgsfield''s own model page before trusting a total.','https://aliteq.com/higgsfield-api-vs-subscription','2026-12-13')
on conflict do nothing;
