-- A campaign image was always 3:4, whatever it was for, and nothing recorded
-- what shape it was. A post now says which formats it needs, a carousel carries
-- its slides, and every image says which format and slide it is.
alter table campaign_posts
  add column if not exists format text,
  add column if not exists formats text[],
  add column if not exists slides jsonb,
  add column if not exists headline text,
  add column if not exists shot text;
alter table campaign_assets
  add column if not exists format text,
  add column if not exists slide_no int,
  add column if not exists headline text,
  add column if not exists line text;
alter table campaign_posts add constraint campaign_posts_format_check
  check (format in ('feed','square','carousel','story','banner','wide'));
alter table campaign_assets add constraint campaign_assets_format_check
  check (format in ('feed','square','carousel','story','banner','wide'));
create index if not exists campaign_assets_post on campaign_assets(post_id);
