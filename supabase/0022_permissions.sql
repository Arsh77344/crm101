-- Staff permissions: areas, role defaults, per-person overrides.
--
-- Before this, all 67 tables carried `using (true)` for select, insert and
-- update. Anyone who could sign in could read and change everything, finance
-- included. The `role` column existed and decided nothing except deletes.
--
-- The model has three steps, in order of precedence:
--   1. owner            -> write, everywhere, always. Nobody can be locked out.
--   2. member_overrides -> this person, this area, whatever you set.
--   3. role_defaults    -> the role's answer for that area.
-- Anything that answers none of these is 'none'. Deny is the default, so a
-- table added next month is private until somebody classifies it, rather than
-- public until somebody notices.

create table if not exists permission_areas (
  area text primary key,
  label text not null,
  sort int not null default 0
);

insert into permission_areas (area, label, sort) values
  ('catalogue',   'Catalogue',   10),
  ('sales',       'Sales',       20),
  ('fulfilment',  'Fulfilment',  30),
  ('marketing',   'Marketing',   40),
  ('measurement', 'Measurement', 50),
  ('messaging',   'Messaging',   60),
  ('money',       'Money',       70),
  ('workspace',   'Workspace',   80)
on conflict (area) do update set label = excluded.label, sort = excluded.sort;

-- Which area each table belongs to. A table missing from here is readable by
-- nobody but the owner; see area_of() below.
create table if not exists area_tables (
  table_name text primary key,
  area text not null references permission_areas(area)
);

insert into area_tables (table_name, area) values
  -- what we sell, and the pictures of it
  ('products','catalogue'), ('product_images','catalogue'), ('product_collections','catalogue'),
  ('collections','catalogue'), ('categories','catalogue'), ('looks','catalogue'),
  ('brands','catalogue'), ('showrooms','catalogue'), ('showroom_products','catalogue'),
  ('showroom_views','catalogue'), ('model_rates','catalogue'), ('clips','catalogue'),
  ('launch_jobs','catalogue'), ('launch_batches','catalogue'),
  -- who buys, and what they bought
  ('orders','sales'), ('order_items','sales'), ('opportunities','sales'), ('carts','sales'),
  ('contacts','sales'), ('companies','sales'), ('contact_companies','sales'),
  ('contact_events','sales'), ('interactions','sales'), ('activities','sales'),
  ('links','sales'), ('link_clicks','sales'),
  -- getting it there, and who made it
  ('shipments','fulfilment'), ('returns','fulfilment'), ('stock_moves','fulfilment'),
  ('suppliers','fulfilment'), ('supplier_orders','fulfilment'),
  -- campaigns, content, and watching the competition
  ('campaigns','marketing'), ('campaign_assets','marketing'), ('campaign_members','marketing'),
  ('campaign_messages','marketing'), ('campaign_posts','marketing'), ('campaign_threads','marketing'),
  ('broadcasts','marketing'), ('broadcast_recipients','marketing'), ('social_plans','marketing'),
  ('occasions','marketing'), ('message_templates','marketing'), ('marketing_permissions','marketing'),
  ('automations','marketing'), ('journey_rules','marketing'),
  ('competitors','marketing'), ('competitor_ads','marketing'), ('competitor_catalogue','marketing'),
  ('competitor_categories','marketing'), ('competitor_notes','marketing'),
  ('competitor_scans','marketing'), ('competitor_terms','marketing'), ('ad_appearances','marketing'),
  -- what happened, and what the agents did
  ('journey_events','measurement'), ('agent_runs','measurement'), ('ai_runs','measurement'),
  -- talking to people
  ('conversations','messaging'), ('conversation_messages','messaging'),
  ('escalation_topics','messaging'),
  -- money in and out
  ('payables','money'), ('payments','money'), ('expenses','money'),
  -- running the place
  ('profiles','workspace'), ('settings','workspace'), ('integrations','workspace'),
  ('audit_log','workspace'), ('tasks','workspace'),
  ('permission_areas','workspace'), ('area_tables','workspace'),
  ('role_defaults','workspace'), ('member_overrides','workspace'), ('invites','workspace')
on conflict (table_name) do update set area = excluded.area;

create table if not exists role_defaults (
  role text not null,
  area text not null references permission_areas(area),
  level text not null check (level in ('none','read','write')),
  primary key (role, area)
);

-- Four roles, as asked for. Written out in full rather than "everything except
-- X", because a default that is implied is a default nobody reads.
insert into role_defaults (role, area, level) values
  -- Manager: everything except the money.
  ('manager','catalogue','write'), ('manager','sales','write'), ('manager','fulfilment','write'),
  ('manager','marketing','write'), ('manager','measurement','write'), ('manager','messaging','write'),
  ('manager','money','none'),      ('manager','workspace','read'),
  -- Marketing: campaigns and content. Reads the catalogue because a campaign
  -- needs to name what it sells; no customers, no money.
  ('marketing','catalogue','read'), ('marketing','sales','none'), ('marketing','fulfilment','none'),
  ('marketing','marketing','write'),('marketing','measurement','read'),('marketing','messaging','none'),
  ('marketing','money','none'),     ('marketing','workspace','read'),
  -- Fulfilment: orders and shipping. Reads orders because that is the thing
  -- being fulfilled; cannot change prices or campaigns.
  ('fulfilment','catalogue','read'),('fulfilment','sales','read'), ('fulfilment','fulfilment','write'),
  ('fulfilment','marketing','none'),('fulfilment','measurement','none'),('fulfilment','messaging','none'),
  ('fulfilment','money','none'),    ('fulfilment','workspace','read'),
  -- Finance: the money. Reads what it is accounting for, changes none of it.
  ('finance','catalogue','read'),   ('finance','sales','read'),   ('finance','fulfilment','read'),
  ('finance','marketing','none'),   ('finance','measurement','read'),('finance','messaging','none'),
  ('finance','money','write'),      ('finance','workspace','read')
on conflict (role, area) do update set level = excluded.level;

-- One person, one area, set by hand. Overrides the role either way: it can
-- open an area the role closes, or close one the role opens.
create table if not exists member_overrides (
  user_id uuid not null references profiles(id) on delete cascade,
  area text not null references permission_areas(area),
  level text not null check (level in ('none','read','write')),
  set_by uuid references profiles(id),
  set_at timestamptz not null default now(),
  primary key (user_id, area)
);

create table if not exists invites (
  invite_id uuid primary key default gen_random_uuid(),
  email text not null,
  role text not null,
  token text not null unique,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  accepted_by uuid references profiles(id),
  revoked_at timestamptz
);
create index if not exists invites_email_idx on invites (lower(email));

-- The roles a person may hold. Both existing rows are 'owner', so widening
-- this constraint changes nothing that is already stored.
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('owner','admin','manager','marketing','fulfilment','finance'));
