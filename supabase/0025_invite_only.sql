-- Invite-only accounts. app/login called signUp openly: anyone with the URL
-- could create an account. They landed as 'pending' with no access, so nothing
-- leaked, but strangers could still hold accounts in the workspace.
--
-- The gate is the trigger, not the login screen. A check in the page is a
-- suggestion -- signUp can be called straight against the API -- so the refusal
-- happens where the row is written.
alter table profiles add column if not exists phone text;
alter table profiles add column if not exists onboarded_at timestamptz;

alter table invites drop constraint if exists invites_role_check;
alter table invites add constraint invites_role_check
  check (role in ('admin','manager','marketing','fulfilment','finance'));

create or replace function new_invite(p_email text, p_role text)
returns table (invite_id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if current_role_name() not in ('owner','admin') then
    raise exception 'Only an owner can invite people.' using errcode = '42501';
  end if;
  if p_role not in ('admin','manager','marketing','fulfilment','finance') then
    raise exception 'Unknown role: %', p_role using errcode = '22023';
  end if;
  if exists (select 1 from profiles p where lower(p.email) = lower(p_email)) then
    raise exception 'That address already has an account here.' using errcode = '23505';
  end if;
  -- One live invitation per address, so an old link cannot be used after you
  -- have changed your mind about it.
  update invites i set revoked_at = now()
    where lower(i.email) = lower(p_email) and i.accepted_at is null and i.revoked_at is null;
  return query
    insert into invites (email, role, token, created_by)
    values (lower(trim(p_email)), p_role, encode(gen_random_bytes(32), 'hex'), auth.uid())
    returning invites.invite_id, invites.token, invites.expires_at;
end;
$$;
revoke all on function new_invite(text, text) from public, anon;
grant execute on function new_invite(text, text) to authenticated;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare inv public.invites%rowtype; meta jsonb; tok text;
begin
  if (select count(*) from public.profiles) = 0 then
    insert into public.profiles (id, email, full_name, phone, role, onboarded_at)
    values (new.id, new.email,
            coalesce(nullif(new.raw_user_meta_data->>'full_name',''), split_part(new.email,'@',1)),
            nullif(new.raw_user_meta_data->>'phone',''), 'owner', now())
    on conflict (id) do nothing;
    return new;
  end if;

  meta := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  tok  := nullif(meta->>'invite_token', '');

  select * into inv from public.invites
   where lower(email) = lower(new.email)
     and revoked_at is null and accepted_at is null and expires_at > now()
   order by created_at desc limit 1;

  if inv.invite_id is null then
    raise exception 'This email address has not been invited to this workspace.'
      using errcode = '42501';
  end if;

  -- The address alone is not enough: anyone who guessed a colleague's address
  -- could otherwise take their place before they got round to joining.
  if tok is distinct from inv.token then
    raise exception 'This invitation link does not match this email address.'
      using errcode = '42501';
  end if;

  insert into public.profiles (id, email, full_name, phone, role, onboarded_at)
  values (new.id, new.email,
          coalesce(nullif(meta->>'full_name',''), split_part(new.email,'@',1)),
          nullif(meta->>'phone',''), inv.role, now())
  on conflict (id) do nothing;

  update public.invites set accepted_at = now(), accepted_by = new.id
   where invite_id = inv.invite_id;
  return new;
end;
$$;

-- invites carries live tokens, so it is not readable by everyone with
-- workspace read the way the rest of that area is.
drop policy if exists area_select on invites;
drop policy if exists area_insert on invites;
drop policy if exists area_update on invites;
create policy invites_owner_only on invites for all to authenticated
  using (current_role_name() in ('owner','admin'))
  with check (current_role_name() in ('owner','admin'));
