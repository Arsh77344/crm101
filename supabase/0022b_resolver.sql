-- Resolves one person's level for one area. Precedence, highest first:
--   owner/admin      -> write, always. The delete rules already treated the
--                       pair as one, and it means nobody can configure
--                       themselves out of their own workspace.
--   member_overrides -> this person, this area, set by hand.
--   role_defaults    -> whatever the role says.
--   nothing          -> 'none'. Deny is the default; unclassified is denied.
create or replace function my_area_level(a text) returns text
language sql stable security definer set search_path = public as $$
  select case
    when current_role_name() in ('owner','admin') then 'write'
    else coalesce(
      (select level from member_overrides where user_id = auth.uid() and area = a),
      (select level from role_defaults where role = current_role_name() and area = a),
      'none')
  end;
$$;

create or replace function can_read(a text) returns boolean
language sql stable security definer set search_path = public as $$
  select my_area_level(a) in ('read','write');
$$;

create or replace function can_write(a text) returns boolean
language sql stable security definer set search_path = public as $$
  select my_area_level(a) = 'write';
$$;

revoke all on function my_area_level(text) from public;
revoke all on function can_read(text) from public;
revoke all on function can_write(text) from public;
grant execute on function my_area_level(text) to authenticated;
grant execute on function can_read(text) to authenticated;
grant execute on function can_write(text) to authenticated;
