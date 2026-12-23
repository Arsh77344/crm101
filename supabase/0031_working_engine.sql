-- Faults found by driving the live system end to end on 2026-12-23.

-- 1. Showrooms. 0022 dropped the rules that let a buyer see the pieces. The old
--    rules also let any visitor read cost prices through the API, so they are
--    not coming back: one function returns exactly what the page shows.
create or replace function public.open_showroom(p_slug text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s showrooms; out jsonb;
begin
  select * into s from showrooms where slug = p_slug;
  if not found then return null; end if;
  if not (coalesce(s.public_enabled, false) and s.status = 'Published') then
    if auth.uid() is null or not coalesce(can_read('catalogue'), false) then return null; end if;
  end if;

  select jsonb_build_object(
    'title', s.title, 'intro_text', s.intro_text, 'cta_text', s.cta_text,
    'pieces', coalesce(jsonb_agg(jsonb_build_object(
      'name', p.public_product_name, 'colour', p.colour, 'fabric', p.fabric,
      'weave_or_motif', p.weave_or_motif, 'description', p.description, 'currency', p.currency,
      'price', case when s.pricing_mode = 'Hidden' then null
                    else coalesce(sp.custom_price, case s.pricing_mode
                      when 'Retail' then p.retail_price when 'Wholesale' then p.wholesale_price end) end,
      'photo', (select i.public_url from product_images i where i.product_id = p.product_id
                 order by i.is_primary desc nulls last, i.created_at limit 1)
    ) order by sp.sort_order nulls last, p.public_product_name)
      filter (where p.product_id is not null), '[]'::jsonb))
  into out
  from showroom_products sp
  join products p on p.product_id = sp.product_id and p.status <> 'Archived'
  where sp.showroom_id = s.showroom_id;

  -- A visit counts only when it is the buyer's, not the owner checking the page.
  if auth.uid() is null then
    if s.contact_id is not null and not exists (select 1 from journey_events
         where contact_id = s.contact_id and kind = 'showroom_view' and occurred_at > now() - interval '1 day') then
      insert into journey_events (contact_id, kind, source, detail)
      values (s.contact_id, 'showroom_view', 'Showroom', s.title);
    end if;
    insert into showroom_views (showroom_id) values (s.showroom_id);
  end if;
  return out;
end $$;
revoke all on function public.open_showroom(text) from public;
grant execute on function public.open_showroom(text) to anon, authenticated;
drop policy if exists public_showroom_read on showrooms;
drop policy if exists public_showroom_product_rows on products;

-- 2. The payment opened with an order was created at zero, before the order had
--    any pieces, and nothing ever filled it in. It now follows the total until
--    somebody has acted on it.
create or replace function public.payment_follows_total() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.total is distinct from old.total then
    update payments set amount = coalesce(new.total, 0)
     where order_id = new.order_id and status = 'Created' and reference is null and link_url is null
       and (amount = 0 or amount = old.total);
  end if;
  return new;
end $$;
revoke all on function public.payment_follows_total() from public, anon, authenticated;
drop trigger if exists orders_payment_amount on orders;
create trigger orders_payment_amount after update on orders
  for each row execute function payment_follows_total();

-- 3. Rules existed for a repeat order and a return, but nothing raised either.
create or replace function public.journey_from_order() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.contact_id is not null then
    insert into journey_events (contact_id, kind, source, detail, value, order_id)
    values (new.contact_id,
            case when exists (select 1 from orders o where o.contact_id = new.contact_id
                               and o.order_id <> new.order_id and coalesce(o.order_status,'') <> 'Cancelled')
                 then 'repeat_order' else 'order_placed' end,
            'Orders', coalesce(new.order_number, 'Order'), new.total, new.order_id);
  end if;
  return new;
end $$;
create or replace function public.journey_from_return() returns trigger
language plpgsql security definer set search_path = public as $$
declare who uuid;
begin
  who := coalesce(new.contact_id, (select contact_id from orders where order_id = new.order_id));
  if who is not null then
    insert into journey_events (contact_id, kind, source, detail, value, order_id)
    values (who, 'return', 'Returns', new.reason, new.amount, new.order_id);
  end if;
  return new;
end $$;
revoke all on function public.journey_from_return() from public, anon, authenticated;
drop trigger if exists returns_journey on returns;
create trigger returns_journey after insert on returns for each row execute function journey_from_return();

-- 4. The rule is called "Low availability alert"; the code asked for "Low stock
--    alert", so it could never run. It also ignored the availability field.
create or replace function public.low_stock_watch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if automation_on('Low availability alert') and new.status = 'Published'
     and ((new.availability = 'Limited' and old.availability is distinct from 'Limited')
       or (coalesce(new.stock_qty, 0) <= 2 and coalesce(old.stock_qty, 0) > 2)) then
    perform task_once('Check availability of ' || new.public_product_name,
      'Nearly out. Ask the brand partner whether more can be made, or mark it unavailable.',
      'High', new.product_id, current_date + 3);
  end if;
  return new;
end $$;
drop trigger if exists products_low_stock on products;
create trigger products_low_stock after update of stock_qty, availability on products
  for each row execute function low_stock_watch();

-- 5. The weekly briefing looked for a key nobody had saved, logged a notice and
--    reported success. It now uses the same runner secret as the other timers.
create or replace function public.run_campaign_briefing() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://fszhitnhcintmuktnzdd.supabase.co/functions/v1/campaign-agent',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-runner-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'runner_secret')),
    body := jsonb_build_object('action', 'briefing', 'provider', 'gemini', 'search', true),
    timeout_milliseconds := 150000);
end $$;
revoke all on function public.run_campaign_briefing() from public, anon, authenticated;

-- 6. A launch had no way to finish: publishing the piece never closed it.
create or replace function public.launch_finished() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'Published' and old.status is distinct from 'Published' then
    update launch_jobs set stage = 'Published', status = 'Done', queue_state = case when queue_state is null then null else 'Done' end,
           finished_at = now(), updated_at = now()
     where product_id = new.product_id and stage <> 'Published';
  end if;
  return new;
end $$;
revoke all on function public.launch_finished() from public, anon, authenticated;
drop trigger if exists products_launch_finished on products;
create trigger products_launch_finished after update of status on products
  for each row execute function launch_finished();
-- The wizard saved finished pieces at the stage it had just completed.
update launch_jobs j set stage = 'Review', updated_at = now()
  from products p
 where p.product_id = j.product_id and p.status = 'Review'
   and j.queue_state is null and j.stage in ('Imagery', 'Copy') and coalesce(p.description, '') <> '';

-- 7. AI calls cut off by the platform stayed "Running" for ever.
create or replace function public.close_dead_ai_runs() returns void
language sql security definer set search_path = public as $$
  update ai_runs set status = 'Failed', error = 'Stopped before it finished, most likely a timeout.'
   where status = 'Running' and created_at < now() - interval '15 minutes';
$$;
revoke all on function public.close_dead_ai_runs() from public, anon, authenticated;
select close_dead_ai_runs();
select cron.schedule('close-dead-ai-runs', '23 * * * *', 'select public.close_dead_ai_runs()');

alter function public.stage_rank(text) set search_path = public;
alter function public.product_images_defaults() set search_path = public;
