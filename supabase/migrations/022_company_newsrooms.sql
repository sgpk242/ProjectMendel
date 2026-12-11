-- Mendel — follow company newsrooms in the Sources Feed
--
-- Companies often announce launches, offtakes, capacity and partnerships on
-- their own press page before wires and trade press pick them up. A followed
-- newsroom is a feed query of type 'newsroom': query_text holds the newsroom
-- page URL and company_id the company it belongs to, so Run, Refresh all,
-- last_run_at, signal tagging and the future scheduled refresh all apply.
--
-- feed_url: the page's RSS / Atom feed when one was found (exact titles and
--   dates, no Jina call); null means the listing page is read instead.
-- seen_urls: canonical post links seen on the last read. The first read only
--   keeps posts from the last 180 days, and everything it saw is recorded
--   here so older posts never show up later.

alter type feed_source_type add value if not exists 'newsroom';

alter table feed_queries
  add column company_id uuid references companies on delete cascade,
  add column feed_url   text,
  add column seen_urls  text[] not null default '{}';

-- A newsroom query always names its company; a search query never does.
-- Compared as text: the enum value added above can't be used as an enum
-- literal in the same transaction.
alter table feed_queries
  add constraint feed_queries_newsroom_company_check
  check ((source_type::text = 'newsroom') = (company_id is not null));

-- One followed newsroom per company.
create unique index feed_queries_user_company_key
  on feed_queries (user_id, company_id) where company_id is not null;

-- The owner-only policies from 006 also need the company to be the caller's.
drop policy "feed_queries: owner can insert" on feed_queries;
drop policy "feed_queries: owner can update" on feed_queries;

create policy "feed_queries: owner can insert" on feed_queries
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (company_id is null
         or exists (select 1 from companies c
                    where c.id = company_id and c.user_id = (select auth.uid())))
  );

create policy "feed_queries: owner can update" on feed_queries
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (company_id is null
         or exists (select 1 from companies c
                    where c.id = company_id and c.user_id = (select auth.uid())))
  );
