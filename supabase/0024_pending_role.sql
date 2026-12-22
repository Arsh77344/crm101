-- handle_new_user() fires on every auth.users insert and wrote role 'sales',
-- which 0022's tightened constraint no longer allowed. Signing up would have
-- failed outright. It surfaced only when a user was actually created -- no
-- amount of reading the schema shows it, because nothing consults the trigger
-- until somebody joins.
--
-- The new default is 'pending', which deliberately has no rows in
-- role_defaults, so my_area_level() falls through to 'none' and a new account
-- can reach nothing until somebody gives it a role. A new account that can
-- read the finances by default is the failure worth engineering against.
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('owner','admin','pending','manager','marketing','fulfilment','finance'));

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)),
          case when (select count(*) from public.profiles) = 0 then 'owner' else 'pending' end)
  on conflict (id) do nothing;
  return new;
end;
$$;
