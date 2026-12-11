-- Row-level security and data-integrity tests (pgTAP).
--
-- Run with `npx supabase start` then `npm run test:db` (= `supabase test db`),
-- which runs every file in supabase/tests against the local Supabase stack
-- with all migrations applied — never the live project. Everything happens
-- inside one transaction that is rolled back.
--
-- Acting as a user: `set local role authenticated` plus a JWT `sub` claim,
-- which is what auth.uid() reads.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(54);

-- ------------------------------------------------------------- fixtures ---
-- Inserted as the table owner, so RLS doesn't apply here.

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'owner@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'other@example.test');

insert into sources (id, user_id, url, url_canonical) values
  ('a0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'https://x.test/1', 'https://x.test/1'),
  ('a0000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'https://x.test/2', 'https://x.test/2'),
  ('a0000000-0000-0000-0000-000000000003', '22222222-2222-2222-2222-222222222222', 'https://y.test/3', 'https://y.test/3');

insert into product_ideas (id, user_id, name) values
  ('b0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Reb M'),
  ('b0000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'rebaudioside M'),
  ('b0000000-0000-0000-0000-0000000000ff', '22222222-2222-2222-2222-222222222222', 'Other user compound');

insert into source_product_ideas (source_id, product_idea_id, context, relevance_score) values
  ('a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'old', 0.5),
  ('a0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002', 'b ctx', 0.9);

insert into product_aliases (user_id, product_idea_id, alias, alias_normalized, kind) values
  ('11111111-1111-1111-1111-111111111111', 'b0000000-0000-0000-0000-000000000001', 'Reb M', 'reb m', 'abbreviation');

insert into companies (id, user_id, name, name_normalized) values
  ('d0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Cargill', 'cargill'),
  ('d0000000-0000-0000-0000-0000000000ff', '22222222-2222-2222-2222-222222222222', 'Other Co', 'other co');

insert into product_companies (product_idea_id, company_id, role, found_by) values
  ('b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'supplier', 'research');

insert into product_applications (product_idea_id, category, application, application_normalized, found_by) values
  ('b0000000-0000-0000-0000-000000000001', 'food_beverage', 'Sugar reduction', 'sugar reduction', 'research');

insert into market_estimates (product_idea_id, base_year, base_value_usd_m, cagr_pct) values
  ('b0000000-0000-0000-0000-000000000001', 2024, 300, 12);

insert into theses (id, user_id, claim) values
  ('c0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Owner thesis'),
  ('c0000000-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'Other thesis');

insert into thesis_sources (thesis_id, source_id, stance) values
  ('c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'supports');

-- ------------------------------------------------------- as the owner ---

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

select is((select count(*)::int from sources), 2, 'owner sees only their own sources');
select is((select count(*)::int from theses), 1, 'owner sees only their own theses');
select is((select count(*)::int from thesis_sources), 1, 'owner sees their thesis links');

select lives_ok(
  $$ insert into source_product_ideas (source_id, product_idea_id, context, relevance_score)
     values ('a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'new', 0.8)
     on conflict (source_id, product_idea_id) do update set context = excluded.context $$,
  're-extraction can upsert an existing compound link (017)'
);
select is(
  (select context from source_product_ideas where source_id = 'a0000000-0000-0000-0000-000000000001'),
  'new', 'the upsert updated the existing link'
);

select throws_ok(
  $$ insert into source_product_ideas (source_id, product_idea_id)
     values ('a0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-0000000000ff') $$,
  '42501', null, 'cannot link own source to another user''s compound'
);
select throws_ok(
  $$ update source_product_ideas set product_idea_id = 'b0000000-0000-0000-0000-0000000000ff'
     where source_id = 'a0000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'cannot re-point a link at another user''s compound'
);
select lives_ok(
  $$ insert into product_aliases (user_id, product_idea_id, alias, alias_normalized, kind)
     values ('11111111-1111-1111-1111-111111111111', 'b0000000-0000-0000-0000-000000000002', 'Sweelin', 'sweelin', 'brand') $$,
  'owner can add an alias to their own compound (020)'
);
select throws_ok(
  $$ insert into product_aliases (user_id, product_idea_id, alias, alias_normalized, kind)
     values ('11111111-1111-1111-1111-111111111111', 'b0000000-0000-0000-0000-000000000001', 'SWEELIN', 'sweelin', 'brand') $$,
  '23505', null, 'an alias belongs to only one of a user''s compounds'
);
select throws_ok(
  $$ insert into product_aliases (user_id, product_idea_id, alias, alias_normalized, kind)
     values ('11111111-1111-1111-1111-111111111111', 'b0000000-0000-0000-0000-0000000000ff', 'stolen', 'stolen', 'name') $$,
  '42501', null, 'cannot add an alias to another user''s compound'
);
select lives_ok(
  $$ insert into product_companies (product_idea_id, company_id, role, found_by)
     values ('b0000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'buyer', 'manual') $$,
  'owner can link their company to their compound (021)'
);
select throws_ok(
  $$ insert into product_companies (product_idea_id, company_id, role, found_by)
     values ('b0000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-0000000000ff', 'buyer', 'manual') $$,
  '42501', null, 'cannot link another user''s company to own compound'
);
select throws_ok(
  $$ insert into product_applications (product_idea_id, category, application, application_normalized, found_by)
     values ('b0000000-0000-0000-0000-0000000000ff', 'pharma', 'x', 'x', 'manual') $$,
  '42501', null, 'cannot add an application to another user''s compound'
);
select throws_ok(
  $$ insert into thesis_sources (thesis_id, source_id, stance)
     values ('c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000003', 'context') $$,
  '42501', null, 'cannot link own thesis to another user''s source'
);
select throws_ok(
  $$ insert into theses (user_id, claim) values ('11111111-1111-1111-1111-111111111111', '   ') $$,
  '23514', null, 'a thesis needs a non-blank claim'
);
select lives_ok(
  $$ insert into feed_queries (user_id, query_text, source_type, company_id)
     values ('11111111-1111-1111-1111-111111111111', 'https://cargill.com/news', 'newsroom',
             'd0000000-0000-0000-0000-000000000001') $$,
  'owner can follow their company''s newsroom (022)'
);
select throws_ok(
  $$ insert into feed_queries (user_id, query_text, source_type, company_id)
     values ('11111111-1111-1111-1111-111111111111', 'https://cargill.com/press', 'newsroom',
             'd0000000-0000-0000-0000-000000000001') $$,
  '23505', null, 'one followed newsroom per company'
);
select throws_ok(
  $$ insert into feed_queries (user_id, query_text, source_type, company_id)
     values ('11111111-1111-1111-1111-111111111111', 'https://other.test/news', 'newsroom',
             'd0000000-0000-0000-0000-0000000000ff') $$,
  '42501', null, 'cannot follow another user''s company''s newsroom'
);
select throws_ok(
  $$ insert into feed_queries (user_id, query_text, source_type)
     values ('11111111-1111-1111-1111-111111111111', 'https://x.test/news', 'newsroom') $$,
  '23514', null, 'a newsroom query must name its company'
);
select throws_ok(
  $$ insert into feed_queries (user_id, query_text, source_type, company_id)
     values ('11111111-1111-1111-1111-111111111111', 'reb m', 'commercial',
             'd0000000-0000-0000-0000-000000000001') $$,
  '23514', null, 'a search query names no company'
);

select lives_ok(
  $$ insert into gras_notices (user_id, grn, substance, match, company_id, product_idea_id)
     values ('11111111-1111-1111-1111-111111111111', 1375, '3-fucosyllactose', 'company',
             'd0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002') $$,
  'owner can record a GRAS notice on their company and product (024)'
);
select throws_ok(
  $$ insert into gras_notices (user_id, grn, substance)
     values ('11111111-1111-1111-1111-111111111111', 1375, 'again') $$,
  '23505', null, 'one row per GRAS notice per user'
);
select throws_ok(
  $$ insert into gras_notices (user_id, grn, substance, company_id)
     values ('11111111-1111-1111-1111-111111111111', 1374, 'x', 'd0000000-0000-0000-0000-0000000000ff') $$,
  '42501', null, 'cannot link a GRAS notice to another user''s company'
);
select throws_ok(
  $$ insert into gras_notices (user_id, grn, substance, product_idea_id)
     values ('11111111-1111-1111-1111-111111111111', 1373, 'x', 'b0000000-0000-0000-0000-0000000000ff') $$,
  '42501', null, 'cannot link a GRAS notice to another user''s product'
);
select throws_ok(
  $$ update gras_notices set review_status = 'bogus' where grn = 1375 $$,
  '23514', null, 'a GRAS notice''s review status is none / pending / resolved / dismissed (025)'
);

select lives_ok(
  $$ insert into product_idea_classes (product_idea_id, class_id, confidence)
     values ('b0000000-0000-0000-0000-000000000002', 'steviol_mogrosides', 0.9) $$,
  'owner can place their product in a class (025)'
);
select throws_ok(
  $$ insert into product_idea_classes (product_idea_id, class_id)
     values ('b0000000-0000-0000-0000-0000000000ff', 'hmos') $$,
  '42501', null, 'cannot place another user''s product in a class'
);
select lives_ok(
  $$ insert into product_ideas (id, user_id, name)
       values ('b0000000-0000-0000-0000-0000000000aa', '11111111-1111-1111-1111-111111111111', 'Mycelium biomass');
     insert into gras_notices (user_id, grn, substance, match, product_idea_id)
       values ('11111111-1111-1111-1111-111111111111', 1330, 'Mycelium biomass', 'family',
               'b0000000-0000-0000-0000-0000000000aa');
     delete from product_ideas where id = 'b0000000-0000-0000-0000-0000000000aa' $$,
  'owner can delete a product that a GRAS notice points at'
);
select is(
  (select count(*)::int from gras_notices where grn = 1330), 0,
  'deleting a product deletes its GRAS notices, so a later check can pick them up again (026)'
);
select throws_ok(
  $$ insert into product_class_additions (user_id, class_id, parent_id, name)
     values ('22222222-2222-2222-2222-222222222222', 'x', 'sweeteners', 'X') $$,
  '42501', null, 'cannot add a class to another user''s map'
);
select lives_ok(
  $$ insert into company_product_reviews (user_id, company_id, product_name, product_name_normalized, role, evidence_url)
     values ('11111111-1111-1111-1111-111111111111', 'd0000000-0000-0000-0000-000000000001',
             'Kojibiose', 'kojibiose', 'supplier', 'https://cargill.test/') $$,
  'owner can queue a product from their company''s website for review (027)'
);
select throws_ok(
  $$ insert into company_product_reviews (user_id, company_id, product_name, product_name_normalized, role, evidence_url)
     values ('11111111-1111-1111-1111-111111111111', 'd0000000-0000-0000-0000-0000000000ff',
             'Kojibiose', 'kojibiose', 'supplier', 'https://other.test/') $$,
  '42501', null, 'cannot queue a product review on another user''s company'
);
select throws_ok(
  $$ insert into company_product_reviews (user_id, company_id, product_name, product_name_normalized, role, evidence_url, reason)
     values ('11111111-1111-1111-1111-111111111111', 'd0000000-0000-0000-0000-000000000001',
             'Probiotics', 'probiotics', 'supplier', 'https://cargill.test/', 'because') $$,
  '23514', null, 'a review reason must be a known one (028)'
);
select lives_ok(
  $$ insert into gras_checks (user_id, message) values ('11111111-1111-1111-1111-111111111111', '3 new notices') $$,
  'owner can record when they last checked GRAS notices (029)'
);

-- ------------------------------------------------- as the other user ---

set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';

select is((select count(*)::int from theses), 1, 'other user sees only their own thesis');
select is((select count(*)::int from source_product_ideas), 0, 'other user sees none of the owner''s compound links');
select is((select count(*)::int from product_aliases), 0, 'other user sees none of the owner''s aliases');
select is((select count(*)::int from product_companies), 0, 'other user sees none of the owner''s suppliers and buyers');
select is((select count(*)::int from market_estimates), 0, 'other user sees none of the owner''s market estimates');
select is((select count(*)::int from gras_notices), 0, 'other user sees none of the owner''s GRAS notices');
select is((select count(*)::int from product_idea_classes), 0, 'other user sees none of the owner''s product classes');
select is((select count(*)::int from company_product_reviews), 0, 'other user sees none of the owner''s product reviews');
select is((select count(*)::int from gras_checks), 0, 'other user sees none of the owner''s GRAS check times');

update source_product_ideas set context = 'hijacked';

select throws_ok(
  $$ select merge_product_ideas('b0000000-0000-0000-0000-000000000002',
       array['b0000000-0000-0000-0000-000000000001']::uuid[], 'x', null, null, null, null, '{}') $$,
  'P0001', null, 'other user cannot merge the owner''s compounds'
);

-- --------------------------------------------------------- unchanged? ---

reset role;
select is(
  (select context from source_product_ideas where source_id = 'a0000000-0000-0000-0000-000000000001'),
  'new', 'other user''s update changed nothing'
);

-- ----------------------------------------------------------- merging ---

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

select lives_ok(
  $$ select merge_product_ideas('b0000000-0000-0000-0000-000000000002',
       array['b0000000-0000-0000-0000-000000000001']::uuid[], 'Rebaudioside M', 4, null,
       92023628, 'Rebaudioside M', array['Reb M']) $$,
  'owner can merge duplicate compounds'
);
select is(
  (select count(*)::int from source_product_ideas where product_idea_id = 'b0000000-0000-0000-0000-000000000002'),
  2, 'merge keeps every source link'
);
select is(
  (select count(*)::int from product_ideas where id = 'b0000000-0000-0000-0000-000000000001'),
  0, 'merge removes the absorbed row'
);
select is(
  (select product_idea_id from product_aliases where alias_normalized = 'reb m'),
  'b0000000-0000-0000-0000-000000000002'::uuid, 'merge moves the absorbed row''s aliases to the survivor'
);
select is(
  (select count(*)::int from product_companies where product_idea_id = 'b0000000-0000-0000-0000-000000000002'),
  2, 'merge moves suppliers and buyers to the survivor'
);
select is(
  (select count(*)::int from market_estimates where product_idea_id = 'b0000000-0000-0000-0000-000000000002'),
  1, 'merge moves market estimates to the survivor'
);

-- ------------------------------------------------- uniqueness (012) ---

reset role;

select throws_ok(
  $$ insert into product_ideas (user_id, name, pubchem_cid)
     values ('11111111-1111-1111-1111-111111111111', 'Another name', 92023628) $$,
  '23505', null, 'one compound per PubChem CID per user'
);
select throws_ok(
  $$ insert into product_ideas (user_id, name)
     values ('11111111-1111-1111-1111-111111111111', 'OTHER USER COMPOUND'),
            ('11111111-1111-1111-1111-111111111111', 'other user compound') $$,
  '23505', null, 'names without a CID are unique case-insensitively'
);
select lives_ok(
  $$ insert into product_ideas (user_id, name, pubchem_cid)
     values ('11111111-1111-1111-1111-111111111111', 'Rebaudioside M', 4242) $$,
  'a name may repeat when the rows have different CIDs'
);

select * from finish();
rollback;
