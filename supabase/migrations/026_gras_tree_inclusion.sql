-- Mendel — GRAS notices: every notice that fits the class map is tracked
--
-- Replaces "watched classes" (025): a GRAS notice from a company not yet in
-- Mendel is now added (company and product) whenever the model is at least
-- 70% sure it belongs on the product class map, in an existing class. 40–70%
-- goes to the review queue on /maintenance; below 40% the notice is ignored
-- and not stored, so the next check analyzes it again. A notifier already in
-- Mendel is recorded on its company without any of this.
--
-- "Not tracked" now means "not stored":
--   - watched_product_classes is dropped;
--   - notices stored only as listed ('none', not waiting for review) are
--     removed, so the next check decides them under the new rules;
--   - deleting a product deletes the GRAS notices that point at it (was
--     "set null"), so a later check can pick the notice up again. Deleting
--     a notice from the review queue removes its row the same way.

drop table watched_product_classes;

delete from gras_notices where match = 'none' and review_status <> 'pending';

alter table gras_notices drop constraint gras_notices_product_idea_id_fkey;
alter table gras_notices
  add constraint gras_notices_product_idea_id_fkey
  foreign key (product_idea_id) references product_ideas on delete cascade;
