-- Connecting outside services from the Integrations page.
--
-- Keys and sign-in tokens live in Vault, encrypted, under names starting
-- 'conn:'. Three functions touch them and only the service role may call those,
-- so a browser can put a key in (through the edge function) and never get one
-- out. The integrations table holds the result of the last real test and
-- nothing secret.

alter table integrations add column if not exists slug text unique;
alter table integrations add column if not exists account_label text;
alter table integrations add column if not exists last_error text;
alter table integrations add column if not exists expires_at timestamptz;

update integrations set slug='wix'       where provider='Wix';
update integrations set slug='shopify'   where provider='Shopify';
update integrations set slug='meta', provider='Instagram & Facebook' where provider='Instagram';
update integrations set slug='whatsapp'  where provider='WhatsApp Business';
update integrations set slug='resend'    where provider='Email (Resend)';
update integrations set slug='razorpay'  where provider='Razorpay';
update integrations set slug='shiprocket' where provider='Shiprocket';
update integrations set slug='openai'    where provider='OpenAI';
update integrations set slug='gemini', provider='Google Gemini' where provider='Image generation';
update integrations set slug='google'    where provider='Google Analytics';
insert into integrations (provider, slug, category, status) values
  ('Anthropic Claude','anthropic','AI','Disconnected'),
  ('Groq','groq','AI','Disconnected'),
  ('NVIDIA','nvidia','AI','Disconnected')
on conflict (provider) do nothing;

-- A status is now the outcome of a test, so nobody sets it by hand. config can
-- hold Shiprocket's session token, so it is not readable from the browser.
drop policy if exists area_insert on integrations;
drop policy if exists area_update on integrations;
drop policy if exists manage_config on integrations;
revoke all on integrations from anon, authenticated;
grant select (integration_id, provider, slug, category, status, account_label,
              last_error, last_checked_at, expires_at, notes) on integrations to authenticated;

-- One row per sign-in in progress. Only a hash of the state is kept, and it is
-- deleted when used.
create table if not exists oauth_states (
  state_hash text primary key,
  slug text not null,
  user_id uuid not null references profiles(id) on delete cascade,
  extra jsonb not null default '{}',
  expires_at timestamptz not null default now() + interval '10 minutes'
);
alter table oauth_states enable row level security;
revoke all on oauth_states from anon, authenticated;
insert into area_tables (table_name, area) values ('oauth_states','workspace')
  on conflict (table_name) do nothing;

create or replace function connection_secrets(names text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(substr(s.name, 6), s.decrypted_secret), '{}'::jsonb)
  from vault.decrypted_secrets s
  where s.name in (select 'conn:' || n from unnest(names) n);
$$;

create or replace function save_connection_secrets(vals jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v text; found_id uuid;
begin
  for k, v in select * from jsonb_each_text(vals) loop
    if k !~ '^[A-Z][A-Z0-9_]{2,60}$' then raise exception 'Bad name'; end if;
    select id into found_id from vault.secrets where name = 'conn:' || k;
    if found_id is null then
      perform vault.create_secret(v, 'conn:' || k);
    else
      perform vault.update_secret(found_id, v);
    end if;
  end loop;
end;
$$;

create or replace function drop_connection_secrets(names text[]) returns void
language sql security definer set search_path = '' as $$
  delete from vault.secrets where name in (select 'conn:' || n from unnest(names) n);
$$;

revoke all on function connection_secrets(text[]) from public, anon, authenticated;
revoke all on function save_connection_secrets(jsonb) from public, anon, authenticated;
revoke all on function drop_connection_secrets(text[]) from public, anon, authenticated;
grant execute on function connection_secrets(text[]) to service_role;
grant execute on function save_connection_secrets(jsonb) to service_role;
grant execute on function drop_connection_secrets(text[]) to service_role;
