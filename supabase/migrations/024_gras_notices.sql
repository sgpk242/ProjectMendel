-- Mendel — FDA GRAS notices on Competitive Intelligence
--
-- A GRAS notice shows a company taking an ingredient to the US food market,
-- often before any launch news. "Check GRAS notices" reads page 1 of FDA's
-- GRAS Notice Inventory (the newest 50, pending ones included) and the
-- detail page of each notice not seen before.
--
-- Each notice is kept per user, because what it matched depends on the
-- user's companies and products:
--   match 'company': the notifier is a company already in Mendel;
--   match 'family':  an unknown notifier, but the substance is in the same
--                    product family as a rated product (judged by Groq;
--                    `family` names it), so the company and product were added;
--   match 'none':    neither; listed only, nothing added.
-- Matched notices link the notifier to the product as a developer in
-- product_companies (found_by 'gras', evidence = the FDA notice page).
-- FDA's letter is updated from the list on later checks (Pending → closed).

alter type intel_origin add value if not exists 'gras';

create type gras_match as enum ('company', 'family', 'none');

create table gras_notices (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users on delete cascade,
  grn              integer not null,
  substance        text not null,
  intended_use     text,
  basis            text,
  notifier         text,
  notifier_address text,
  fda_letter       text,
  letter_url       text,
  notice_pdf_url   text,
  closure_date     date,
  match            gras_match not null default 'none',
  family           text,
  company_id       uuid references companies on delete set null,
  product_idea_id  uuid references product_ideas on delete set null,
  first_seen_at    timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (user_id, grn)
);

create index gras_notices_company_id_idx on gras_notices (company_id) where company_id is not null;
create index gras_notices_product_idea_id_idx on gras_notices (product_idea_id) where product_idea_id is not null;

alter table gras_notices enable row level security;

create policy "gras_notices: owner can select" on gras_notices
  for select to authenticated using (user_id = (select auth.uid()));

-- A linked company or product must be the caller's own.
create policy "gras_notices: owner can insert" on gras_notices
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (company_id is null
         or exists (select 1 from companies c where c.id = company_id and c.user_id = (select auth.uid())))
    and (product_idea_id is null
         or exists (select 1 from product_ideas p where p.id = product_idea_id and p.user_id = (select auth.uid())))
  );

create policy "gras_notices: owner can update" on gras_notices
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (company_id is null
         or exists (select 1 from companies c where c.id = company_id and c.user_id = (select auth.uid())))
    and (product_idea_id is null
         or exists (select 1 from product_ideas p where p.id = product_idea_id and p.user_id = (select auth.uid())))
  );

create policy "gras_notices: owner can delete" on gras_notices
  for delete to authenticated using (user_id = (select auth.uid()));
