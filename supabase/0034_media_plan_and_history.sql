-- The owner approves which platforms, which formats and how many of each before
-- a post is written, so that plan is kept with the campaign. A reel is planned
-- as a cover, a script and a shot list; the video itself comes from elsewhere.
alter table campaign_posts
  add column if not exists script jsonb,
  add column if not exists video_url text,
  add column if not exists phase text;
alter table campaigns
  add column if not exists media_plan jsonb,
  add column if not exists test_plan text,
  add column if not exists learned text;
alter table campaign_posts drop constraint if exists campaign_posts_format_check;
alter table campaign_posts add constraint campaign_posts_format_check
  check (format in ('feed','square','carousel','story','reel','banner','wide'));
alter table campaign_assets drop constraint if exists campaign_assets_format_check;
alter table campaign_assets add constraint campaign_assets_format_check
  check (format in ('feed','square','carousel','story','reel','banner','wide'));
alter table campaign_posts drop constraint if exists campaign_posts_video_url_check;
alter table campaign_posts add constraint campaign_posts_video_url_check
  check (video_url is null or video_url ~* '^https?://');

-- A changed script or video is a changed post, so it is read again too.
create or replace function public.guard_post_review() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  boss boolean := current_role_name() in ('owner','admin');
  cleared boolean := new.status in ('Approved','Scheduled','Published');
  was_cleared boolean := false;
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' then was_cleared := old.status in ('Approved','Scheduled','Published'); end if;

  if boss then
    if cleared and not was_cleared then new.reviewed_by := auth.uid(); new.reviewed_at := now(); end if;
  else
    if tg_op = 'INSERT' then
      new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
    else
      new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at; new.review_note := old.review_note;
      if was_cleared and old.status <> 'Published' and
         row(new.title,new.body,new.hashtags,new.cta,new.product_id,new.headline,new.slides,new.script,new.video_url,new.formats,new.channel,new.placement,new.scheduled_for,new.campaign_id)
         is distinct from
         row(old.title,old.body,old.hashtags,old.cta,old.product_id,old.headline,old.slides,old.script,old.video_url,old.formats,old.channel,old.placement,old.scheduled_for,old.campaign_id) then
        new.status := 'In review'; cleared := false;
      end if;
    end if;
    if cleared and new.reviewed_at is null and (tg_op = 'INSERT' or new.status is distinct from old.status) then
      raise exception 'Only an owner or admin can approve a post. Send it for review instead.';
    end if;
  end if;
  if not cleared then new.reviewed_by := null; new.reviewed_at := null; end if;
  return new;
end $$;

-- What each campaign brought in, counted from orders and tracked links. Totals
-- only: whoever may read marketing sees the numbers, not the orders behind them.
create or replace function public.campaign_results()
returns table (campaign_id uuid, links int, clicks int, orders int, revenue numeric, first_orders int)
language sql stable security definer set search_path = public as $$
  select c.campaign_id,
    (select count(*)::int from links l where l.campaign_id = c.campaign_id),
    (select coalesce(sum(l.clicks),0)::int from links l where l.campaign_id = c.campaign_id),
    (select count(*)::int from orders o where o.last_touch_campaign = c.campaign_id
       and coalesce(o.order_status,'') not in ('Cancelled','Refunded')),
    (select coalesce(sum(o.total),0) from orders o where o.last_touch_campaign = c.campaign_id
       and coalesce(o.order_status,'') not in ('Cancelled','Refunded')),
    (select count(*)::int from orders o where o.first_touch_campaign = c.campaign_id
       and coalesce(o.order_status,'') not in ('Cancelled','Refunded'))
  from campaigns c
  where auth.role() = 'service_role' or can_read('marketing');
$$;
revoke all on function public.campaign_results() from public, anon;
grant execute on function public.campaign_results() to authenticated, service_role;
