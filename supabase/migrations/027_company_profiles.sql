-- Mendel — company profiles built from a homepage URL
--
-- A company can now be added by hand on the Competitive Intelligence page
-- from its homepage URL. A background run reads the homepage and up to four
-- of the site's own pages (About, Products, Solutions, …) and fills in:
--   - description and headquarters, each kept only when a quote from the
--     page supports it (profile_evidence holds the page and quote per field;
--     a field edited by hand is marked {"manual": true} and never replaced
--     by a later run);
--   - products the company sells or develops. A product already in Mendel is
--     linked straight away; a new one is placed on the product class map and
--     added at >= 0.70 confidence in an existing class, sent to
--     company_product_reviews (Maintenance) at 0.40–0.70 or when a new class
--     is proposed, and ignored below 0.40;
--   - a suggested newsroom (followed only when the user confirms it).
-- profile_status tracks the run (pending → running → complete / failed),
-- profile_notes summarizes what it found, profile_error why it failed.
--
-- product_companies.found_by gains 'company_profile' for links found this way
-- (evidence_url = the company page the product was read from).

alter type intel_origin add value if not exists 'company_profile';

alter table companies
  add column description            text,
  add column headquarters           text,
  add column profile_evidence       jsonb not null default '{}'::jsonb,
  add column profile_status         text check (profile_status in ('pending', 'running', 'complete', 'failed')),
  add column profile_notes          text,
  add column profile_error          text,
  add column profiled_at            timestamptz,
  add column suggested_newsroom_url text;

create table company_product_reviews (
  id                      uuid primary key default gen_random_uuid(),
  user_id                 uuid not null references auth.users on delete cascade,
  company_id              uuid not null references companies on delete cascade,
  product_name            text not null,
  product_name_normalized text not null,
  aliases                 text[] not null default '{}',
  brands                  text[] not null default '{}',
  role                    text not null check (role in ('supplier', 'developer')),
  class_id                text,
  class_confidence        real,
  proposed_class          jsonb,
  evidence_url            text not null,
  quote                   text,
  created_at              timestamptz not null default now(),
  unique (company_id, product_name_normalized)
);

create index company_product_reviews_user_id_idx on company_product_reviews (user_id);

alter table company_product_reviews enable row level security;

create policy "company_product_reviews: owner can select" on company_product_reviews
  for select to authenticated using (user_id = (select auth.uid()));
create policy "company_product_reviews: owner can insert" on company_product_reviews
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from companies c where c.id = company_id and c.user_id = (select auth.uid()))
  );
create policy "company_product_reviews: owner can update" on company_product_reviews
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from companies c where c.id = company_id and c.user_id = (select auth.uid()))
  );
create policy "company_product_reviews: owner can delete" on company_product_reviews
  for delete to authenticated using (user_id = (select auth.uid()));
