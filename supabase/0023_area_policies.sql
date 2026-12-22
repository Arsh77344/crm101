-- Replaces every wide-open policy with an area-aware one.
--
-- Before: 159 of 206 policies were `using (true)` with `with check (true)`.
-- Select, insert and update were unrestricted for anyone who could sign in;
-- only delete checked anything. After: 0 wide open, 244 area policies, all 72
-- tables covered.
--
-- Policies that already carried a condition -- the owner/admin delete rules --
-- are left exactly as they were.
do $$
declare r record; pol record;
begin
  for r in
    select t.tablename, a.area
    from pg_tables t join area_tables a on a.table_name = t.tablename
    where t.schemaname = 'public'
  loop
    for pol in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = r.tablename
        and coalesce(qual,'true') = 'true' and coalesce(with_check,'true') = 'true'
    loop
      execute format('drop policy %I on %I', pol.policyname, r.tablename);
    end loop;

    execute format('drop policy if exists area_select on %I', r.tablename);
    execute format('drop policy if exists area_insert on %I', r.tablename);
    execute format('drop policy if exists area_update on %I', r.tablename);

    -- profiles is the one table everybody must reach whatever their settings:
    -- current_role_name() reads it, so closing somebody's workspace access by
    -- hand would otherwise stop them loading their own account.
    if r.tablename = 'profiles' then
      execute 'create policy area_select on profiles for select to authenticated
               using (can_read(''workspace'') or id = auth.uid())';
    else
      execute format('create policy area_select on %I for select to authenticated using (can_read(%L))',
                     r.tablename, r.area);
    end if;

    execute format('create policy area_insert on %I for insert to authenticated with check (can_write(%L))',
                   r.tablename, r.area);
    execute format('create policy area_update on %I for update to authenticated using (can_write(%L)) with check (can_write(%L))',
                   r.tablename, r.area, r.area);

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = r.tablename and cmd in ('DELETE','ALL')
    ) then
      execute format('create policy area_delete on %I for delete to authenticated
                      using (current_role_name() = any (array[''owner'',''admin'']))', r.tablename);
    end if;
  end loop;
end $$;
