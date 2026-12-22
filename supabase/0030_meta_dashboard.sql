-- What the Meta dashboard shows. meta-sync writes these once a day; nothing
-- here is ever sent back to Meta. Days are kept, so the history outlasts the
-- 90 days Meta itself keeps for Instagram.
create table if not exists meta_ad_days (
  day date not null,
  account_id text not null,
  campaign_id text not null,
  campaign_name text,
  currency text,
  spend numeric not null default 0,
  impressions bigint not null default 0,
  clicks bigint not null default 0,
  purchases numeric not null default 0,
  purchase_value numeric not null default 0,
  primary key (day, campaign_id)
);
create table if not exists meta_ig_days (
  day date not null,
  ig_id text not null,
  reach bigint, views bigint, profile_views bigint, interactions bigint, followers bigint,
  primary key (day, ig_id)
);
create table if not exists meta_posts (
  media_id text primary key,
  ig_id text not null,
  permalink text, caption text, kind text, thumb_url text, posted_at timestamptz,
  likes bigint, comments bigint, reach bigint, saves bigint, shares bigint, views bigint
);
-- Figures that cannot be added up from days (reach counts people once), the
-- best ads, and how the last sync went.
create table if not exists meta_snapshots (
  key text primary key,
  data jsonb not null,
  taken_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['meta_ad_days','meta_ig_days','meta_posts','meta_snapshots'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('grant select on %I to authenticated', t);
    execute format('drop policy if exists area_select on %I', t);
    execute format('create policy area_select on %I for select to authenticated using (can_read(''measurement''))', t);
    insert into area_tables (table_name, area) values (t, 'measurement') on conflict (table_name) do nothing;
  end loop;
end $$;

-- 03:17 UTC, 8:47 in India. Skipped entirely until Meta is connected.
select cron.schedule('meta-daily-sync', '17 3 * * *', $cron$
  select net.http_post(
    url := 'https://fszhitnhcintmuktnzdd.supabase.co/functions/v1/meta-sync',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-runner-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'runner_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 150000)
  where exists (select 1 from integrations where slug = 'meta' and status = 'Connected');
$cron$);
