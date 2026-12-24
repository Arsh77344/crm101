-- Nothing goes out until an owner or admin has read it. Before this, anyone who
-- could write marketing could mark a post Published. The rule is here and not
-- only on the page: a hidden button protects nothing.
--
-- A post that changes after it was approved, or whose images change, goes back
-- for review unless the person changing it could have approved it anyway.
alter table campaign_posts drop constraint if exists campaign_posts_status_check;
alter table campaign_posts add constraint campaign_posts_status_check
  check (status in ('Idea','Draft','In review','Changes asked','Approved','Scheduled','Published'));
alter table campaign_posts
  add column if not exists reviewed_by uuid references profiles(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text;
-- What a campaign says and looks like, kept on the campaign so that every image
-- and every post can be made from it and checked against it.
alter table campaigns
  add column if not exists key_line text,
  add column if not exists spine text,
  add column if not exists market text,
  add column if not exists casting text,
  add column if not exists occasion_name text,
  add column if not exists look_id uuid references looks(look_id) on delete set null;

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
         row(new.title,new.body,new.hashtags,new.cta,new.product_id,new.headline,new.slides,new.formats,new.channel,new.placement,new.scheduled_for,new.campaign_id)
         is distinct from
         row(old.title,old.body,old.hashtags,old.cta,old.product_id,old.headline,old.slides,old.formats,old.channel,old.placement,old.scheduled_for,old.campaign_id) then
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
revoke all on function public.guard_post_review() from public, anon, authenticated;
drop trigger if exists campaign_posts_review on campaign_posts;
create trigger campaign_posts_review before insert or update on campaign_posts
  for each row execute function guard_post_review();

create or replace function public.image_change_reopens_review() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and current_role_name() not in ('owner','admin') then
    update campaign_posts set status = 'In review'
     where post_id = coalesce(new.post_id, old.post_id) and status in ('Approved','Scheduled');
  end if;
  return null;
end $$;
revoke all on function public.image_change_reopens_review() from public, anon, authenticated;
drop trigger if exists campaign_assets_review on campaign_assets;
create trigger campaign_assets_review after insert or update or delete on campaign_assets
  for each row execute function image_change_reopens_review();
