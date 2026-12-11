-- Mendel — when GRAS notices were last checked
--
-- The GRAS notices list on Competitive Intelligence persists between checks,
-- so it needs to show when FDA was last checked to tell whether it's stale.
-- A check that finds nothing new writes no notice, so the time can't be read
-- from gras_notices: one row per user records the last check, its one-line
-- result and, if it failed, the error.

create table gras_checks (
  user_id     uuid primary key references auth.users on delete cascade,
  checked_at  timestamptz not null default now(),
  message     text,
  error       text
);

alter table gras_checks enable row level security;

create policy "gras_checks: owner can select" on gras_checks
  for select to authenticated using (user_id = (select auth.uid()));
create policy "gras_checks: owner can insert" on gras_checks
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "gras_checks: owner can update" on gras_checks
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "gras_checks: owner can delete" on gras_checks
  for delete to authenticated using (user_id = (select auth.uid()));
