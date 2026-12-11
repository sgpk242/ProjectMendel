-- Mendel — follow companies
--
-- The Companies directory lists every company extraction and market research
-- have found, which grows quickly and is mostly noise. Following a company
-- marks the ones being tracked, so the directory can switch between
-- "Following" and "All companies". Separate from following a newsroom: a
-- followed company needn't have a newsroom, and vice versa.
-- null = not followed; the timestamp records when it was followed.

alter table companies add column followed_at timestamptz;

create index companies_user_followed_idx on companies (user_id) where followed_at is not null;
