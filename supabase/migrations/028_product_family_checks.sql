-- Mendel — keeping families of products out of the product list
--
-- Company websites (and sometimes sources) name families of products
-- ("fatty acids", "probiotics", "protein ingredients") where a product is one
-- specific thing. The app now drops clear families and sends names that only
-- look like one to review. Two columns support that:
--
-- product_ideas.category_checked_at: set when the user keeps a product that
--   the /maintenance "Products that look like categories" step flagged, so it
--   isn't flagged again.
-- company_product_reviews.reason: why an item is in the review queue beyond
--   its class confidence; 'possible_category' = its name reads like a family.

alter table product_ideas add column category_checked_at timestamptz;

alter table company_product_reviews
  add column reason text check (reason in ('possible_category'));
