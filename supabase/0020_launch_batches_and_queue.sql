-- Launching many pieces at once, without the browser holding the work.
-- Applied 16 December 2026. See also 0021 for the claim function's final form.
--
-- Today the page drives the loop: it calls the function once per mode and the
-- tab has to stay open. For one piece that is fine. For ten it is not -- the
-- run is long, and closing the laptop halfway loses the work after paying for
-- it. So the browser's job becomes "write down what to do", and something on
-- the server does it.
--
-- Deliberately one STEP per invocation rather than one job: an edge function
-- has a wall-clock limit, a single piece with six photographs already runs
-- close to it, and a timeout mid-job is exactly the expensive failure this is
-- meant to prevent.
create table if not exists launch_batches (
  batch_id    uuid primary key default gen_random_uuid(),
  title       text,
  look_ids    uuid[] not null default '{}',
  state       text not null default 'Queued',
  held_reason text,
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users (id)
);

alter table launch_jobs add column if not exists batch_id uuid references launch_batches (batch_id) on delete set null;
-- The machine's view of the job, kept apart from `stage`, which is the human
-- one a person sets from a dropdown. Conflating them means a person changing a
-- dropdown silently re-runs paid work.
alter table launch_jobs add column if not exists queue_state text;
alter table launch_jobs add column if not exists position int;
alter table launch_jobs add column if not exists look_id uuid references looks (look_id);
alter table launch_jobs add column if not exists folder_name text;
alter table launch_jobs add column if not exists attempts int not null default 0;
alter table launch_jobs add column if not exists claimed_at timestamptz;

create index if not exists launch_jobs_queue_idx on launch_jobs (queue_state, position)
  where queue_state is not null;
create index if not exists launch_jobs_batch_idx on launch_jobs (batch_id, position);

create or replace view batch_progress as
select
  b.batch_id, b.title, b.state, b.held_reason, b.created_at,
  count(j.job_id)                                   as jobs,
  count(*) filter (where j.queue_state = 'Done')    as done,
  count(*) filter (where j.queue_state = 'Failed')  as failed,
  count(*) filter (where j.queue_state = 'Running') as running,
  count(*) filter (where j.queue_state = 'Queued')  as queued
from launch_batches b
left join launch_jobs j on j.batch_id = b.batch_id
group by b.batch_id, b.title, b.state, b.held_reason, b.created_at;

alter table launch_batches enable row level security;
create policy launch_batches_rw on launch_batches
  for all to authenticated using (true) with check (true);
