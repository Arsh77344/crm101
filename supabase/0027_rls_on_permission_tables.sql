-- The five permission tables had policies but RLS was never switched on, so the
-- policies were never consulted. (Applied to the live database 2026-12-22.)
alter table permission_areas  enable row level security;
alter table area_tables       enable row level security;
alter table role_defaults     enable row level security;
alter table member_overrides  enable row level security;
alter table invites           enable row level security;

do $$ declare t text; begin
  foreach t in array array['permission_areas','area_tables','role_defaults','member_overrides'] loop
    execute format('drop policy if exists area_insert on %I', t);
    execute format('drop policy if exists area_update on %I', t);
    execute format('drop policy if exists rules_owner_write on %I', t);
    execute format('create policy rules_owner_write on %I for all to authenticated
      using (current_role_name() in (''owner'',''admin''))
      with check (current_role_name() in (''owner'',''admin''))', t);
  end loop;
end $$;

revoke execute on function my_area_level(text) from anon;
revoke execute on function can_read(text) from anon;
revoke execute on function can_write(text) from anon;
revoke execute on function current_role_name() from anon;
revoke execute on function new_invite(text, text) from anon;
