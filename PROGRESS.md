# Mendel progress

Last updated: 2026-12-12

Updated by Claude at each milestone. Durable rules and the decisions log live in `CLAUDE.md`.

## Done

- **Phases 0–3:** scaffold, schema, RLS, auth; six-stage ingest pipeline with dedup and similarity; dashboard search, filters, quick actions, collections, source detail; funding tracker, Product Idea Radar and product pages, papers feed.
- **Phase 3+:** PWA mobile capture (Android share sheet), Wikipedia descriptions on product pages.
- **S1 — full-text compound extraction** (migration 011): its own stage after ingest returns; works for papers, press releases, news and white papers; skips references and boilerplate; each compound records its source chunk.
- **S2 — PubChem normalization** (012): compounds dedupe on PubChem CID; reviewed merge flow on `/maintenance`.
- **S3 — theses** (013, 014): `/theses` with review dates and overdue flags, linking from source pages, suggested related sources; confidence field removed.
- **Feed:** "Commercial" query type (wires and trade press, 015) separate from open-web News; per-type query guides; tile renamed "Web-Scraped Sources for Review".
- **Industrial / Pharma toggle** on the Product Idea Radar (016), with AI tagging and a picker on product pages.
- **Maintenance** in the nav.
- **Fixes:** re-extract RLS failure (017); Groq requests sized to the tokens-per-minute limit, with split-and-retry on 413.
- **Test suite:** Vitest unit tests (`npm test`) and 31 pgTAP database tests (`npm run test:db`).
- **Feed cleanup:** web searches drop listing pages (category, tag, topic, author, archive, search and section pages, homepages), and stored ones are hidden on `/feed` and the dashboard tile; spinner and error message on "Ingest"; "Papers" labels renamed to "Sources"; dashboard tile renamed "Manual Source Upload".
- **Feed articles only + signals** (018): web results need a publish date (Jina date field, URL, or a byline date near the top of the page), which is now stored and shown. Each refresh classifies unclassified new/reviewed items with Groq (title + snippet) into a signal type (funding, partnership, acquisition, product launch, offtake/supply, capacity, regulatory, setback, research, market analysis, other) plus a one-line note; `/feed` filters by signal. Refresh reports added / skipped / classified counts.
- **Signals follow articles into the library** (019): ingesting a feed item copies its signal and note onto the source (classifying it on the spot if the refresh hadn't); shown as a badge on library cards and an editable "Signal" picker plus "What happened" note on the source page. The migration backfills sources already ingested from classified feed items. Directly captured sources start untagged.
- **Compound identity** (020):
  - **Molecule category** on every product (small molecule, protein, enzyme…). Set at extraction while empty, editable on the product page, with a `/maintenance` backfill.
  - **Descriptions by class:** PubChem for small molecules; Wikipedia only on an exact-title match for a generic name, never a brand; otherwise the source's own description. Each product has a Refresh button.
  - **Aliases** (`product_aliases`): names, brands, abbreviations and PubChem synonyms. A new mention matching any alias links to the existing product. Shown on the product page, where any alias can be made the header or removed.
  - **Header** = the generic name the most sources use, unless pinned by hand.
  - **Production routes** per source: taken from the article; otherwise a deep dig at ingest (up to 3 relevant article links, then a web search, at most 5 pages, quote-verified). Shown under "How it's made" with evidence links.
  - **Re-extract on `/maintenance`** now covers every source extracted before this, to collect brands, categories and routes.

- **Competitive Intelligence page** (`/competitive-intelligence`, in the nav): a placeholder listing the planned GRAS scraper and competitor sitemap monitor.
- **Market intel on product pages** (021):
  - **Market:** a size range across recent estimates, plus forecast, growth rate (CAGR) and main regions, with the largest region highlighted. A table lists every estimate with its publisher and link. When the product itself has no published size, its parent category is used and labelled as category-level.
  - **Suppliers / buyers / developers** (`companies` + `product_companies`) and **applications** (`product_applications`), each with an evidence link, removable with ×. Companies can also be added by hand.
  - **Where the data comes from:** "Research market" on each product page runs an on-demand web research pass (market-report wires, open web, producer and customer pages; at most 8 pages; quote-verified; PubChem "Use and Manufacturing" for compounds with a CID). Ingest also captures companies and applications named in each article. `/maintenance` has a bulk run for products rated 1–5.
  - **Shared page reader:** `src/lib/research/page-reader.ts`, used by both research and the production-route deep dig.
- **Products page and product page workflow:**
  - **`/products`** (in the nav): every product, searchable by any name, brand or abbreviation; filters for rated / unrated / de-listed, market and category; sortable by interest, market size, growth rate, suppliers and buyers, sources and last activity; rate inline; restore de-listed products.
  - **Product page:**
    - rate it there, or Re-list it if de-listed;
    - a summary strip at the top: market size, growth rate, suppliers / buyers, sources and last activity, with Notes moved up beside it;
    - sources become an **Activity** timeline: date, signal badge, what each source said about the product and its production route, newest first, filterable by signal.
  - **Source pages** link every compound to its product page, not only rated ones; de-listed compounds stay unlinked.
- **Schema-behind notice:** `/products` and product pages now show "your database is missing a migration — run `npm run db:push`" instead of crashing (or claiming "Product not found") when the live database lacks a migration. Triggered by migration 021 not being applied after a pull.
- **Run a single feed query:** a new query runs on its own as soon as it's added; each query in Manage queries has a Run button; "Refresh all queries" still runs everything. Each query shows when it last ran ("Dec 10, 3:42 PM (2 h ago)" or "Never run"). The run loop lives in `src/lib/feed/run-queries.ts`; `POST /api/feed/refresh` takes an optional `{ queryId }`.
- **Companies on the Competitive Intelligence page:** a directory of every company found by ingest or market research, with the products it supplies, buys or develops (linked to product pages). Search by company or product, filter by role. De-listed products are left out.
- **Company newsrooms** (022): follow a company's press page from its row in the Companies directory.
  - **Finding the page:** paste the URL (or its RSS feed), or click Find: it tries the usual paths on the company's website (`/news`, `/newsroom`, `/press`…), then runs one web search. You pick the right page and confirm.
  - **How it's stored:** a followed newsroom is a feed query of type "Company newsroom", so it has Run, Refresh all and last run like any other query. It appears under Manage queries with the company's name.
  - **How posts are read:** through its RSS / Atom feed when it has one; otherwise the page is read with Jina Reader and its article links are taken.
  - **What gets added:** the first read adds posts from the last 180 days. After that, only posts not seen before are added. Items are signal-tagged and labelled "<Company> newsroom" in the feed. The feed can now be filtered by query type.
  - Following fills in the company's website if it was empty.
  - **Run results:** a run whose page or feed has nothing recognisable as a post says "No posts found". One whose posts were all seen before says "No new posts".
- **Company pages** (`/competitive-intelligence/company/[id]`):
  - **What's on it:** the newsroom (follow, run, its latest 15 posts with signal tags), products by role with their evidence, and the ingested sources that cite the company.
  - **Links in:** company names link here from the Companies directory and from Suppliers and buyers on product pages.
  - **Not yet:** company notes.
- "+ Follow newsroom" is now a visible button. It was faint muted text.
- **Follow companies** (023):
  - ☆ Follow / ★ Following on each company in the directory and on its page. This is separate from following its newsroom.
  - The Companies section has a **Following / All companies** toggle. It opens on Following once you follow anyone.
  - The "Followed newsrooms" checkbox is gone; the newsroom status is still shown on each row.
- **Newsroom page reading, fixes after Tate & Lyle and ADM read as empty:**
  - **Card links:** links whose text spans several lines (a whole card: heading, date, summary) are now matched. Before, only single-line links were read, so card layouts found nothing.
  - **Dates:** numeric dates like `12/10/2026` are read month-first, unless the page shows day-first dates or that reading would be in the future. A date written beside a post now beats a URL that only gives year and month.
  - **More links:** Jina's links summary is added, so links missing from its page text are still seen.
  - **Why nothing was found:** "No posts found" now says how many links the page had and why they were left out. If it had none, the page may be built by JavaScript or block automated readers.
  - These fixes are untested against the real pages: this environment can't reach tateandlyle.com, adm.com or Jina Reader.
- **Newsroom reading, second round (checked against the real pages, saved as test fixtures):**
  - **Why the first fixes weren't enough:** Tate & Lyle's cards are an empty link with the icon, title and date *below* it, so every post came out undated, and a first read drops undated posts. That gave "No new posts", and those links were then remembered as seen. ADM's dated list is `investors.adm.com/news`; `adm.com/en-us/news` has no dated list.
  - **Overlay cards:** an empty link now takes the title (the first heading that isn't an icon link) and the date from the lines below it, up to the next card. The Tate & Lyle page now gives its posts with titles and dates.
  - **Dates in titles and slugs:** a date inside a title ("Results on November 3, 2026") or slug ("results-six-months-30-september-2026") is what the post is about. The date written beside it now wins, and the title keeps its date.
  - **Fewer stray links:** once a page dates its posts, undated links outside those posts' sections are dropped. `/news/default.aspx` (the listing itself) and one-word pages under the newsroom ("CustomModules") are no longer posts. Two-word slugs under `/news/` (e.g. `/news/circularity-action`) are.
  - **Homepage redirects:** following an address that redirects to the company's home page is refused, with a hint to paste the News or Press releases page. Find skips usual paths that do this (Tate & Lyle's `/news` does).
  - **First read with undated posts:** it now says "No new posts. Note: found N posts, M without a readable date…" instead of a bare "No new posts".
- **Newsrooms that load their list with JavaScript (ADM's investor site):** Jina Reader sometimes captured the page before the list appeared, so a read had menu links only ("found 4 posts, 4 without a readable date"). Now, when a read has no dated posts, the page is read once more without Jina's cache and with a 30-second wait; the waited read came back complete 3 times out of 3. Menu pages outside the newsroom's path ("board-of-directors", "investor-email-alerts") are no longer taken as posts.
- **Companies added by hand need a URL:** on a product page, "Add company" requires an evidence URL (a page showing the company supplies, buys or develops the product). It shows as the entry's evidence link instead of "added by hand". Entries added before this keep "added by hand".
- **GRAS notice scraper** (024), on Competitive Intelligence: **Check GRAS notices** reads page 1 of FDA's GRAS Notice Inventory (the newest 50, pending ones included) by direct fetch, then the FDA page of each notice not seen before (notifier, address, intended use, basis, notice PDF, FDA letter).
  - **Matching:**
    - **Your company:** the notifier is a company already in Mendel, matched on its name, with regional subsidiaries like "Novozymes North America Inc." and parenthesised cities matching the parent. The notice's product is matched by PubChem CID or alias, or created unrated. The company is linked to it as **developer**, with the FDA notice as evidence.
    - **Product family:** an unknown notifier whose product Groq places in the same family as a rated product (e.g. 3-FL beside your 2'-FL: human milk oligosaccharides). The company and product are added, linked the same way.
    - **Not tracked:** the notice is listed only.
  - **Seen notices:** they aren't re-read in detail. When FDA's letter changes on the list (Pending → "FDA has no questions"), the notice is updated.
  - **Where it shows:** every notice is listed in a GRAS notices section, with All / Matched filters, the FDA letter, and links to the company and product. Company pages show their notices. Product pages show the notifier under Developer.
  - **Not used:** the inventory's Excel export (it returns an error page) and Jina Reader (it blocks this FDA host for anonymous use).
  - **Not yet tested here:** the Groq family step had no live run (no Groq key in this environment). The parsers are tested against FDA pages saved on 2026-12-11.
- **Product class map** (025): your tree of biomanufactured products by end use, committed as `src/lib/product-classes/tree.json` (8 branches, 64 classes). Classes you add from the review queue are stored per user and merged in.
  - **Product Class Tree page** (`/product-class-tree`, in the nav after Products):
    - one card per end-use branch, with sub-classes as a collapsible outline; Expand all / Collapse all;
    - each class shows its examples, note and "see also" links (which jump to the related class);
    - product and GRAS notice counts, including sub-classes; the product count links to `/products?class=<id>`;
    - a search box (e.g. "casein" → Dairy Proteins) and a header with classified / unclassified product counts.
  - **GRAS notices now use the map instead of "same product family":** each notice is placed in a class with a confidence.
    - A notice from a company in Mendel is still recorded on it.
    - A notice from a new company was added only when its class was "watched" — superseded the same day, see below.
  - **Products get classes too** (several allowed):
    - `/maintenance` Step 4 classifies products already in the library (rated first, de-listed skipped);
    - new products are classified after compound extraction;
    - product pages show a "Classes" line: chips linking to the tree, "(uncertain)" below 70%, ✕ to remove, "+ class" to add. Hand edits are never replaced by the model.
  - `/products` has a product-class filter (a class includes the classes under it).
  - `/maintenance` steps renumbered: Step 4 is the class map; re-extract and research are now Steps 5 and 6.
- **GRAS notices: every notice that fits the tree is tracked** (026, replaces watched classes):
  - **Known notifier:** recorded on its company, as before, with no class check (Groq still gives the product's short name and classes).
  - **New notifier**, by Groq's confidence that the product belongs on the tree (in a class, or a class the tree should add):
    - **≥ 70%** in an existing class: the company and product are added;
    - **40–70%**, or a class the tree is missing: **Review GRAS notice classes** on `/maintenance`. **Approve** it in a class (or add the class and approve) to enter it; **Delete** it to stop tracking;
    - **below 40%:** ignored and not stored. The next check analyzes it again.
  - **"Not tracked" now means "not stored":** the GRAS list shows tracked notices and those waiting for review. Notices stored as listed-only by earlier checks were removed by 026, and are decided again on the next check.
  - **Delete on product pages** (beside De-list): deletes the product and its GRAS notices, so a later check can pick the notice up again. De-list still hides and keeps everything.
  - Watch toggles removed from the Product Class Tree page.
- **Add a company from its homepage** (027), on Competitive Intelligence: **+ Add company** takes a homepage URL (name optional).
  - **Checks first:** the address must load (directly, or through Jina Reader when the site blocks plain requests) and not redirect to another site. A company already in Mendel (same site or same name) is refused with a link to it.
  - **Then:** the company is created, followed, and its page opens with "Building profile from the website…" while a background run reads the homepage plus up to 4 of the site's pages (Products, About, Technology / Pipeline, chosen from the homepage's links; Careers, News, Contact and the like skipped).
  - **Profile:** description and headquarters, each kept only with a quote from the page it came from, shown with that page as its source. A name guessed from the page title ("Home | Tate & Lyle" → "Tate & Lyle") gives way to the name the pages use. Founded year and business type are left out, as you asked.
  - **Products** the company sells (supplier) or is developing (developer), each quote-checked. When the site names none, one web search ("<company> products ingredients") and its top 2 pages; a page from another site only counts when its quote names the company.
    - already in Mendel (CID or alias): linked to the company straight away;
    - new, by the class tree (plan A, same bands as GRAS): **≥ 70%** in an existing class → added and linked; **40–70%** or a proposed class → **Review products from company websites** on `/maintenance` (approve in a class, add a class and approve, or delete); **below 40%** → ignored.
    - links carry the page as evidence (`found_by 'company_profile'`).
  - **Newsroom:** a likely newsroom is suggested on the company page with **Follow newsroom**; nothing is followed without your click.
  - **Refresh profile** on any company page re-reads the site. **Edit** sets description or headquarters by hand; hand edits are never replaced.
  - **Shared code:** product find-or-create (`src/lib/product-match.ts`), the tree decision (`decideByTree`) and the review class choice are now shared with the GRAS scraper.
  - **Not yet tested live:** no Jina or Groq key here. Page picking is tested against the Tate & Lyle and ADM homepages saved on 2026-12-11.
- **Being added to Mendel is an activity:** products added from a GRAS notice or a company's website have no sources, so they showed no "last activity". Now the day a product was added counts:
  - `/products` "Last activity" and the product page's "Sources · last activity" take the later of the newest source and the day it was added;
  - the product page's Activity timeline has an **Added to Mendel** entry, placed by date, saying what added it: the FDA GRAS notice (GRN link and notifier), the company's website, or the source; "added by hand" otherwise.
- **Families of products are no longer added as products** (028). Triggered by C16 Biosciences ("fatty acids", "fatty alcohols") and Novonesis (probiotics, prebiotics, synbiotics, protein ingredients in review).
  - **Word check** (`src/lib/product-classes/category-check.ts`): a plural family noun (acids, alcohols, oils, proteins, enzymes, cultures, ingredients, probiotics / prebiotics / synbiotics…) with only generic words in front ("fatty", "protein", "specialty") reads as a **category**, and so does a class name on the tree. A family noun with a specific modifier ("marine fatty acids") is a **possible** category. Digits, primes and Greek letters ("omega-3 fatty acids", "α-lactalbumin") make it specific.
  - **Company websites:** the prompt asks for one specific product per entry, and marks families with `level: family`. Families are set aside and named in the run's notes ("Skipped 3 families of products (…)"). If the site names only families, the one web search is led by them ("Novonesis probiotics synbiotics prebiotics products") and up to 2 top pages are read for specific products. A possible category never goes straight in; it goes to review with a "Looks like a category" badge. The class tree's classifier also flags a family; a confident family is skipped.
  - **Ingest:** the compound prompt says list members, never the family; category names are dropped.
  - **GRAS:** a notice whose product reads like a category, or that the classifier flags as a family, goes to review instead of being added.
  - **Cleanup:** `/maintenance` → **Products that look like categories** lists existing ones (de-listed skipped). **Delete** removes the product; **Keep** marks it as real (`product_ideas.category_checked_at`) so it isn't listed again. Review items on `/maintenance` whose names read like a category (including the 4 Novonesis entries) carry a badge.
- **Companies directory sorted alphabetically** (case ignored) on Competitive Intelligence, instead of by number of products.
- **GRAS notices show when they were last checked** (029): a line above "Check GRAS notices" on Competitive Intelligence gives the time of the last check ("Dec 11, 3:42 PM (2 h ago)") and its result, or the error if it failed; "Never checked" before the first. Stored per user in `gras_checks`, since a check that finds nothing new writes no notice.
## Next

Reprioritized with you on 2026-12-10; thesis work tabled on 2026-12-11. Work top to bottom.

1. **Company newsrooms: live check (yours).** Unfollow Tate & Lyle and ADM, then follow them again (earlier runs marked their posts as seen, and following again starts a fresh first read):
   - Tate & Lyle: `https://www.tateandlyle.com/articles/all` (all news) or `https://www.tateandlyle.com/articles/4` (press releases only);
   - ADM: `https://investors.adm.com/news`.

   Also follow 2–3 more newsrooms, at least one with an RSS feed and one without. Check that:
   - items appear dated within the last 180 days;
   - they get signal tags;
   - nothing from navigation or category pages gets in.

   Send any newsroom that brings in junk links or finds no posts. Pages built by JavaScript may read as empty; their RSS feed is the workaround. Newsrooms run on demand until #5 exists.
2. **Add company: finish the live check (yours).** Companies were added on 2026-12-11, but Groq's token limit ran out before the profiles could be checked. Once tokens reset, click **Refresh profile** on one or two and look for errors in the Last run line. Add 2–3 companies you don't have yet, e.g. one ingredient maker with a product catalogue and one startup with a pipeline page. Check that the description and headquarters are right and sourced, that the products found are real products of theirs (not categories or other companies' products), and where they landed (added, review on `/maintenance`, ignored per the run's "Last run" line). Send any company whose products come out empty or wrong, with its URL.
3. **Product page follow-ups** (from the 2026-12-08 review). Quick win first:
   - **watch a product:** one click creates a Commercial feed query for its names.

   Then:
   - **company notes:** a notes field on company pages (the page itself is done);
   - **expert brief:** facts, uncertainties and questions to ask, copyable as Markdown;
   - **research freshness:** show "running" after a reload, a stale badge after 90 days, optional automatic re-research on new commercial signals;
   - **radar:** show the market range, growth rate and new activity.
4. **Patent scraper** (Competitive Intelligence): new patent filings by tracked companies and on tracked products. Settle first:
   - the source: Google Patents, USPTO or EPO;
   - matching to companies (assignee) and products (aliases);
   - how often it runs (on a button, like GRAS, until #5 exists).
5. **Scheduled refresh** of feed queries, newsrooms and GRAS. It needs scheduled jobs, which depend on the hosting decision (open question 5).
6. **Competitor sitemap monitor** (Competitive Intelligence): fetch competitors' `sitemap.xml` on a schedule and flag added, removed and changed URLs as possible signs of internal work. Needs #5. Open design points:
   - the competitor list (followed companies are the obvious start);
   - how often to fetch;
   - sitemap index and `lastmod` handling;
   - how to show and triage the diffs.
7. **Structured event extraction:** dated launches, partnerships, funding rounds, offtake and capacity announcements, and approvals, linked to companies and compounds. Cheaper now that signal tags and `companies` exist.
8. **Trend view** built on those events.
9. **Chat** with citations (currently a stub).

**Tabled (2026-12-11):** thesis development, including linking theses to products and "New thesis about this product". `/theses` keeps working as it is.

## Open questions

(2026-12-11: product page curation ideas dropped at your call: editing market estimates, production routes and descriptions, and "Same as…" merge.)

Reviewed with you on 2026-12-10. Closed since then: the `/maintenance` live run (all steps work, now numbered Step 1–5), Commercial feed results, the post-020 steps, and network access for OpenAlex and Wikipedia in the cloud environment (both allowed and reachable).

1. **Groq tier and cost (open, no decision yet):** stay on the free tier, or upgrade and set `GROQ_TPM_LIMIT`? The free tier's per-minute and daily caps make a long paper take about 10–12 minutes and can stall a large backfill. Model work keeps growing:
   - each ingest adds up to 5 extra page reads and Groq calls for production routes;
   - each Research market run is up to about 10 Groq calls and 8 page reads (a few minutes; the `/maintenance` bulk run takes that long per product).
2. **Market research quality (ongoing):**
   - The live check passes in general.
   - **Fixed:** a page's "USD 236 million" could be read as 236 billion (allulose), and the two were shown as one range. Figures are now checked against how the page writes them (see the decisions log). Click Research again on allulose to replace its estimates.
   - **Still open:** junk market-report publishers. Send examples as you find them so they can be excluded.
3. **Undated-page filter (ongoing, looks good so far):** if a refresh reports many "undated" skips and few new items, send the refresh line.
4. **Listing-page filter (ongoing):** it judges by link patterns and page titles. Send any category page that still gets through. A WordPress category two levels deep (`/category/a/b/`) is let through on purpose, because GEN files real articles at `/topics/<area>/<slug>/`.
5. **Hosting (open, no decision yet):** which Vercel plan? Several routes set `maxDuration` 300, and extraction on Groq's free tier runs well past that.
6. **Database tests on your PC (answered 2026-12-11):** Docker Desktop is installed (WSL turned on by hand after `wsl --install` failed), and `npm run test:db` passes on your PC, so every case in `rls.test.sql` (through migration 029) has now run. Run it again after any migration that changes RLS or constraints; Claude will say when.
7. **Deleted review notices come back (open, by design for now):** a notice deleted from the review queue is analyzed again on the next check while it's among FDA's newest 50, and will likely land in review again. If that's a nuisance, deleted notices can be remembered and skipped instead.
8. **Product classes and merges (small, open):** merging duplicate products (`/maintenance` Step 1) keeps the survivor's classes; the absorbed product's classes are dropped, not moved. Merges normally run before classification, so this rarely matters. Say if merges should carry classes over.
9. **Products from company websites that you delete come back (open, by design for now):** deleting one from the review queue drops it, but the next Refresh profile of that company may find it again. Same trade-off as GRAS notices (7).
10. **Name guessing (small, open):** a company added without a name is named from its homepage title, then renamed to the name its pages use. If the pages' name is already taken by another company, the guess stays. Company renaming isn't built yet; type the name when adding to avoid this, and say if you want renaming.
11. **`npm run db:push` can't connect from your PC (open, 2026-12-12):** the database connection to Supabase's pooler times out, on home Wi-Fi and on a phone hotspot, with both CLI 2.117 and 3.6. There's no IP ban, the port answers, and the dashboard is healthy. It may relate to the WSL / Docker install or antivirus. Everything through 029 is applied (checked in the SQL Editor), so nothing is pending. Until it's fixed, a new migration is applied by pasting it into the SQL Editor with an `insert into supabase_migrations.schema_migrations (version, name)` line. Tried without success: `--dns-resolver https`. Migrations 028 and 029 were pushed by the CLI on 2026-12-11, so it broke after that, around the WSL / Docker install. Untried: quitting Docker Desktop and running `wsl --shutdown` before pushing, and pausing third-party antivirus. CLI 3 pushes to the local stack unless given `--remote`.
