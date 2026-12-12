-- What a run actually produced, beside what it consumed.
--
-- tokens_in and tokens_out were already here but image runs never wrote them,
-- so the expensive half of the bill was invisible: 37 image runs, zero with a
-- token count, while every cheap text run recorded its usage properly.
--
-- These three make the waste countable. image_calls minus images_out is what
-- was generated, paid for, and thrown away because the check rejected it.
alter table ai_runs add column if not exists images_out  int;
alter table ai_runs add column if not exists image_calls int;
alter table ai_runs add column if not exists check_calls int;

comment on column ai_runs.images_out is
  'Images kept and stored by this run.';
comment on column ai_runs.image_calls is
  'Generation calls made, including attempts the check rejected. image_calls - images_out is the waste.';
comment on column ai_runs.check_calls is
  'Verification calls made against the owner''s own photographs.';
