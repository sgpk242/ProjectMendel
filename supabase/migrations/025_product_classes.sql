-- Mendel — product class map: watched classes, user additions, product
-- classes, and GRAS notices classified into the map
--
-- The class map is a tree of biomanufactured products by end use (Food,
-- Beverage & Nutrition › Infant & Medical Nutrition › Human Milk
-- Oligosaccharides, …). Its base lives in the repo
-- (src/lib/product-classes/tree.json), versioned with the code; class ids
-- below are that file's ids, or ids of classes the user added. They are text,
-- not foreign keys, because the base tree isn't in the database; the app
-- checks them against the merged tree.
--
-- product_class_additions: classes the user added to the map (from the GRAS
--   review queue on /maintenance), each under a parent class.
-- watched_product_classes: classes the user watches. A GRAS notice from an
--   unknown company is added (company and product) only when its class, or
--   an ancestor of it, is watched.
-- product_idea_classes: the classes a product belongs to (several allowed),
--   with the model's confidence; assigned_by 'manual' rows are never
--   replaced by a model run. product_ideas.classified_at marks products the
--   model has looked at (whether or not it found a class), so the
--   /maintenance backfill doesn't retry the same products forever.
-- gras_notices: the notice's class and confidence, the new class the model
--   proposed when nothing fit, the substance's short product name (used if
--   the notice is added after review), and review_status: 'pending' when the
--   confidence is below 0.70 or a new class was proposed (shown on
--   /maintenance), 'resolved' / 'dismissed' after review.

create table product_class_additions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users on delete cascade,
  class_id   text not null,
  parent_id  text not null,
  name       text not null,
  examples   text[] not null default '{}',
  note       text,
  created_at timestamptz not null default now(),
  unique (user_id, class_id)
);

alter table product_class_additions enable row level security;

create policy "product_class_additions: owner can select" on product_class_additions
  for select to authenticated using (user_id = (select auth.uid()));
create policy "product_class_additions: owner can insert" on product_class_additions
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "product_class_additions: owner can update" on product_class_additions
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "product_class_additions: owner can delete" on product_class_additions
  for delete to authenticated using (user_id = (select auth.uid()));

create table watched_product_classes (
  user_id    uuid not null references auth.users on delete cascade,
  class_id   text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, class_id)
);

alter table watched_product_classes enable row level security;

create policy "watched_product_classes: owner can select" on watched_product_classes
  for select to authenticated using (user_id = (select auth.uid()));
create policy "watched_product_classes: owner can insert" on watched_product_classes
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "watched_product_classes: owner can delete" on watched_product_classes
  for delete to authenticated using (user_id = (select auth.uid()));

create table product_idea_classes (
  product_idea_id uuid not null references product_ideas on delete cascade,
  class_id        text not null,
  confidence      real,
  assigned_by     text not null default 'model' check (assigned_by in ('model', 'manual')),
  created_at      timestamptz not null default now(),
  primary key (product_idea_id, class_id)
);

alter table product_ideas add column classified_at timestamptz;

create index product_idea_classes_class_id_idx on product_idea_classes (class_id);

alter table product_idea_classes enable row level security;

create policy "product_idea_classes: owner can select" on product_idea_classes
  for select to authenticated
  using (exists (select 1 from product_ideas p
                 where p.id = product_idea_id and p.user_id = (select auth.uid())));
create policy "product_idea_classes: owner can insert" on product_idea_classes
  for insert to authenticated
  with check (exists (select 1 from product_ideas p
                      where p.id = product_idea_id and p.user_id = (select auth.uid())));
create policy "product_idea_classes: owner can update" on product_idea_classes
  for update to authenticated
  using (exists (select 1 from product_ideas p
                 where p.id = product_idea_id and p.user_id = (select auth.uid())))
  with check (exists (select 1 from product_ideas p
                      where p.id = product_idea_id and p.user_id = (select auth.uid())));
create policy "product_idea_classes: owner can delete" on product_idea_classes
  for delete to authenticated
  using (exists (select 1 from product_ideas p
                 where p.id = product_idea_id and p.user_id = (select auth.uid())));

alter table gras_notices
  add column class_id         text,
  add column class_confidence real,
  add column proposed_class   jsonb,
  add column short_name       text,
  add column review_status    text not null default 'none'
    check (review_status in ('none', 'pending', 'resolved', 'dismissed'));

create index gras_notices_review_pending_idx on gras_notices (user_id) where review_status = 'pending';
