-- 1. new_invite called gen_random_bytes with search_path = public, but pgcrypto
--    lives in the extensions schema, so every call failed. Earlier tests wrote
--    invite rows directly and never called it.
alter function public.new_invite(text, text) set search_path = public, extensions;

-- 2. update_own_profile lets a person edit their own row, role included, so
--    anyone could make themselves owner. The policy stays (people edit their own
--    name and phone); the role and email are guarded here. auth.uid() is null
--    for the signup trigger and the service role, which must still write them.
create or replace function public.guard_profile_role()
returns trigger language plpgsql security definer set search_path = public as $$
declare me text;
begin
  if auth.uid() is null then return new; end if;
  me := current_role_name();
  if new.role is distinct from old.role then
    if me not in ('owner','admin') then
      raise exception 'Only an owner or admin can change roles.' using errcode = '42501';
    end if;
    if me <> 'owner' and (old.role = 'owner' or new.role = 'owner') then
      raise exception 'Only an owner can change who is an owner.' using errcode = '42501';
    end if;
  end if;
  if new.email is distinct from old.email and me not in ('owner','admin') then
    raise exception 'Ask an owner to change this email address.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_role() from public, anon, authenticated;
drop trigger if exists guard_profile_role on profiles;
create trigger guard_profile_role before update on profiles
  for each row execute function public.guard_profile_role();

-- 3. A view runs as its creator unless told otherwise, which skips row level
--    security on everything it reads.
alter view contact_profile     set (security_invoker = true);
alter view order_vendors       set (security_invoker = true);
alter view occasions_upcoming  set (security_invoker = true);
alter view conversation_state  set (security_invoker = true);
alter view ad_performance      set (security_invoker = true);
alter view competitor_cadence  set (security_invoker = true);
alter view look_usage          set (security_invoker = true);
alter view batch_progress      set (security_invoker = true);
