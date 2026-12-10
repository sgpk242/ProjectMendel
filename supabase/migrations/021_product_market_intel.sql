-- Mendel — market intel on product pages: market size, suppliers, buyers,
-- applications
--
-- Product pages showed what a compound is and how it's made, but not the
-- commercial picture: how big its market is, who makes it, who buys it and
-- what it's used for. These come from the web (market-report press
-- releases, company and trade-press pages), found by an on-demand research
-- pass per product, and from the articles you ingest. Every row records the
-- page or source it came from and, where the model found it, the quote.
--
-- companies is its own table (one row per company per user) so suppliers
-- and buyers of different products, and later structured events, point at
-- the same company.
--
-- Market estimates are kept individually: market-report figures disagree
-- widely, so the page shows the range across them rather than an average.
-- A re-run replaces a product's researched estimates. scope = 'category'
-- marks figures for a parent category (e.g. high-intensity sweeteners) used
-- when the compound itself has no published market size.

-- ------------------------------------------------------------ enums ---

create type company_role as enum ('supplier', 'buyer', 'developer');

create type application_category as enum (
  'food_beverage',
  'dietary_supplements',
  'infant_nutrition',
  'cosmetics_personal_care',
  'pharma',
  'animal_feed',
  'agriculture',
  'materials_textiles',
  'chemicals_fuels',
  'other'
);

create type intel_origin as enum ('ingest', 'research', 'manual');

create type market_scope as enum ('product', 'category');

-- -------------------------------------------------------- companies ---

create table companies (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users on delete cascade,
  name            text not null,
  name_normalized text not null,
  website         text,
  created_at      timestamptz not null default now()
);

create unique index companies_user_name_key on companies (user_id, name_normalized);

alter table companies enable row level security;

create policy "companies: owner can select" on companies
  for select to authenticated using (user_id = (select auth.uid()));
create policy "companies: owner can insert" on companies
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "companies: owner can update" on companies
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "companies: owner can delete" on companies
  for delete to authenticated using (user_id = (select auth.uid()));

-- ------------------------------------------------ product_companies ---

create table product_companies (
  id              uuid primary key default gen_random_uuid(),
  product_idea_id uuid not null references product_ideas on delete cascade,
  company_id      uuid not null references companies on delete cascade,
  role            company_role not null,
  detail          text,
  source_id       uuid references sources on delete set null,
  evidence_url    text,
  quote           text,
  found_by        intel_origin not null,
  created_at      timestamptz not null default now(),
  unique (product_idea_id, company_id, role)
);

create index product_companies_company_id_idx on product_companies (company_id);

alter table product_companies enable row level security;

create policy "product_companies: owner can select" on product_companies
  for select to authenticated
  using (exists (select 1 from product_ideas p
                 where p.id = product_idea_id and p.user_id = (select auth.uid())));
create policy "product_companies: owner can insert" on product_companies
  for insert to authenticated
  with check (
    exists (select 1 from product_ideas p
            where p.id = product_idea_id and p.user_id = (select auth.uid()))
    and exists (select 1 from companies c
                where c.id = company_id and c.user_id = (select auth.uid()))
  );
create policy "product_companies: owner can update" on product_companies
  for update to authenticated
  using (exists (select 1 from product_ideas p
                 where p.id = product_idea_id and p.user_id = (select auth.uid())))
  with check (
    exists (select 1 from product_ideas p
            where p.id = product_idea_id and p.user_id = (select auth.uid()))
    and exists (select 1 from companies c
                where c.id = company_id and c.user_id = (select auth.uid()))
  );
create policy "product_companies: owner can delete" on product_companies
  for delete to authenticated
  using (exists (select 1 from product_ideas p
                 where p.id = product_idea_id and p.user_id = (select auth.uid())));

-- --------------------------------------------- product_applications ---

create table product_applications (
  id                     uuid primary key default gen_random_uuid(),
  product_idea_id        uuid not null references product_ideas on delete cascade,
  category               application_category not null,
  application            text not null,
  application_normalized text not null,
  source_id              uuid references sources on delete set null,
  evidence_url           text,
  quote                  text,
  found_by               intel_origin not null,
  created_at             timestamptz not null default now(),
  unique (product_idea_id, application_normalized)
);

alter table product_applications enable row level security;

create policy "product_applications: owner can select" on product_applications
  for select to authenticated
  using (exists (select 1 from product_ideas p
                 where p.id = product_idea_id and p.user_id = (select auth.uid())));
create policy "product_applications: owner can insert" on product_applications
  for insert to authenticated
  with check (exists (select 1 from product_ideas p
                      where p.id = product_idea_id and p.user_id = (select auth.uid())));
create policy "product_applications: owner can update" on product_applications
  for update to authenticated
  using (exists (select 1 from product_ideas p
                 where p.id = product_idea_id and p.user_id = (select auth.uid())))
  with check (exists (select 1 from product_ideas p
                      where p.id = product_idea_id and p.user_id = (select auth.uid())));
create policy "product_applications: owner can delete" on product_applications
  for delete to authenticated
  using (exists (select 1 from product_ideas p
                 where p.id = product_idea_id and p.user_id = (select auth.uid())));

-- ------------------------------------------------- market_estimates ---

create table market_estimates (
  id                   uuid primary key default gen_random_uuid(),
  product_idea_id      uuid not null references product_ideas on delete cascade,
  scope                market_scope not null default 'product',
  scope_label          text,
  publisher            text,
  published_year       int,
  base_year            int,
  base_value_usd_m     numeric,  -- null when the page didn't state USD
  forecast_year        int,
  forecast_value_usd_m numeric,
  cagr_pct             numeric,
  currency_original    text,     -- e.g. 'USD', 'EUR'
  value_original       text,     -- the figure as written, e.g. 'EUR 1.2 billion'
  geographies          text[] not null default '{}',
  largest_region       text,
  evidence_url         text,
  quote                text,
  created_at           timestamptz not null default now()
);

create index market_estimates_product_idea_id_idx on market_estimates (product_idea_id);

alter table market_estimates enable row level security;

create policy "market_estimates: owner can select" on market_estimates
  for select to authenticated
  using (exists (select 1 from product_ideas p
                 where p.id = product_idea_id and p.user_id = (select auth.uid())));
create policy "market_estimates: owner can insert" on market_estimates
  for insert to authenticated
  with check (exists (select 1 from product_ideas p
                      where p.id = product_idea_id and p.user_id = (select auth.uid())));
create policy "market_estimates: owner can delete" on market_estimates
  for delete to authenticated
  using (exists (select 1 from product_ideas p
                 where p.id = product_idea_id and p.user_id = (select auth.uid())));

-- ---------------------------------------------- research progress ---

alter table product_ideas
  add column research_status compound_status,
  add column research_error  text,
  add column researched_at   timestamptz;

-- ------------------------------------------- merge_product_ideas v3 ---
-- As in 020, plus: suppliers / buyers, applications and market estimates
-- move to the survivor (duplicates of what the survivor already has are
-- dropped).

create or replace function merge_product_ideas(
  survivor_id   uuid,
  absorbed_ids  uuid[],
  new_name      text,
  new_rating    int,
  new_notes     text,
  new_cid       int,
  new_canonical text,
  new_synonyms  text[]
) returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if (select count(*) from product_ideas where id = survivor_id or id = any(absorbed_ids))
     <> 1 + coalesce(array_length(absorbed_ids, 1), 0) then
    raise exception 'merge_product_ideas: unknown or duplicate product idea id';
  end if;

  insert into source_product_ideas
    (source_id, product_idea_id, context, relevance_score, chunk_id, names_used,
     production_method, production_detail, production_evidence_url)
  select distinct on (source_id)
    source_id, survivor_id, context, relevance_score, chunk_id, names_used,
    production_method, production_detail, production_evidence_url
  from source_product_ideas
  where product_idea_id = any(absorbed_ids)
  order by source_id, relevance_score desc nulls last
  on conflict (source_id, product_idea_id) do nothing;

  insert into product_companies
    (product_idea_id, company_id, role, detail, source_id, evidence_url, quote, found_by, created_at)
  select survivor_id, company_id, role, detail, source_id, evidence_url, quote, found_by, created_at
  from product_companies
  where product_idea_id = any(absorbed_ids)
  on conflict (product_idea_id, company_id, role) do nothing;

  insert into product_applications
    (product_idea_id, category, application, application_normalized, source_id, evidence_url,
     quote, found_by, created_at)
  select survivor_id, category, application, application_normalized, source_id, evidence_url,
         quote, found_by, created_at
  from product_applications
  where product_idea_id = any(absorbed_ids)
  on conflict (product_idea_id, application_normalized) do nothing;

  -- market_estimates has no update policy, so move them by re-inserting.
  insert into market_estimates
    (product_idea_id, scope, scope_label, publisher, published_year, base_year, base_value_usd_m,
     forecast_year, forecast_value_usd_m, cagr_pct, currency_original, value_original,
     geographies, largest_region, evidence_url, quote, created_at)
  select survivor_id, scope, scope_label, publisher, published_year, base_year, base_value_usd_m,
         forecast_year, forecast_value_usd_m, cagr_pct, currency_original, value_original,
         geographies, largest_region, evidence_url, quote, created_at
  from market_estimates
  where product_idea_id = any(absorbed_ids);

  update product_aliases
  set product_idea_id = survivor_id
  where product_idea_id = any(absorbed_ids);

  delete from product_ideas where id = any(absorbed_ids);

  update product_ideas
  set name              = new_name,
      interest_rating   = new_rating,
      notes             = new_notes,
      pubchem_cid       = new_cid,
      canonical_name    = new_canonical,
      synonyms          = coalesce(new_synonyms, '{}'),
      reference_extract = null,
      reference_url     = null,
      reference_source  = null
  where id = survivor_id;

  insert into product_aliases (user_id, product_idea_id, alias, alias_normalized, kind)
  select user_id, id, new_name, normalize_alias(new_name), 'name'
  from product_ideas where id = survivor_id
  on conflict (user_id, alias_normalized) do nothing;
end;
$$;
