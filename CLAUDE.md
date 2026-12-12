@AGENTS.md

# Mendel

Session-to-session status (done / next / open questions) lives in `PROGRESS.md`; read it at the start of a session.

## Goal

Mendel is my personal research intelligence app for industrial biomanufacturing. It captures URLs, fully ingests them, and helps me (a) build fluency to speak with industry experts, (b) build conviction on where the industry is heading for my career, and (c) produce commercial insights on biomanufactured products, primarily commercial ingredients, secondarily pharma starting materials, and as a low priority, government-contract manufacturing. The direction as of Nov 2026 is to shift from a library of papers toward tracking commercial signals and recording my own testable theses.

## Tech stack

- **Framework:** Next.js 16.3 App Router, React 19, TypeScript, Tailwind CSS v4. `next.config.ts` only sets `allowedDevOrigins` for ngrok/cloudflared tunnels.
- **Database:** Supabase Postgres + pgvector (`@supabase/supabase-js`, `@supabase/ssr`); migrations in `supabase/migrations/`, pushed by `npm run db:push` (`scripts/db-remote.mjs`, transaction pooler, `SUPABASE_DB_PASSWORD`). Supabase CLI v3: commands target the local stack unless given `--remote`.
- **Auth:** Supabase email/password; session refreshed in `src/proxy.ts` → `src/lib/supabase/middleware.ts`.
- **Extraction:** Jina Reader (`r.jina.ai`), `src/lib/pipeline/extract.ts`.
- **Classification:** Groq `openai/gpt-oss-120b` via `groq-sdk`, `src/lib/pipeline/classify.ts`.
- **Embeddings:** Cohere `embed-v4.0` called directly at `api.cohere.com`, 1024 dims (`vector(1024)`).
- **Feeds and lookups:** OpenAlex + Jina Search (`src/lib/feed/`; "Commercial" queries are restricted to the sites in `commercial-sites.ts`); Wikipedia REST for product descriptions (`src/lib/wikipedia.ts`); PubChem PUG REST for compound normalization (`src/lib/pubchem.ts`, cached in `compound_lookups`).
- **Mobile:** PWA with a Web Share Target (`src/app/manifest.ts`, `/capture`, `public/sw.js`).
- **Hosting:** local dev today; Vercel planned. `/api/ingest` sets `maxDuration`.

## Conventions

- **Files:** kebab-case. Components in `src/components/<area>/`. Pages are server components that query Supabase directly via `createClient()` (`src/lib/supabase/server.ts`). Client components mutate through `src/app/api/<resource>/[id]/route.ts`, then call `router.refresh()`.
- **API routes:** call `supabase.auth.getUser()` first and return 401 without a user. Validate the body by hand; errors return `{ error }` with a status code.
- **Pipeline:** one stage per module in `src/lib/pipeline/`, exchanging the plain-data types in `pipeline/types.ts`, not DB rows. `ingest.ts` orchestrates and advances `sources.ingest_status` at each step; failures record `ingest_error` and re-throw. Persistence lives in `store.ts`.
- **Migrations:** `NNN_snake_case.sql`, zero-padded and sequential, each with a header comment explaining why. Never edit an applied migration; add a new one.
- **RLS:** enabled on every table, policies `to authenticated` using `(select auth.uid())`. Owner tables check `user_id = (select auth.uid())`, with `with check` on insert and update. Junction tables check ownership via `exists (select 1 from sources ...)`. The secret key bypasses RLS, so any code using it must filter by `user_id`.
- **DB types:** `npm run db:types` regenerates `src/lib/types/database.ts` from the live project; Claude hand-edits it to match each new migration. Never put helpers in it (they live in `src/lib/embedding.ts`).
- **Enums:** mirror DB enums as `as const` arrays plus label maps in `src/lib/constants.ts`.
- **One-off data fixes** go on `/maintenance` (in the nav) as an authenticated, session-scoped flow: no secret key, preview before writing.
- **Compound markets:** `product_ideas.market` is industrial / pharma / both (null = untagged). The model only fills untagged rows; a manual tag is never overwritten.
- **Product-idea ratings:** `interest_rating` null = never rated, 0 = de-listed, 1–5 = rated (only 1–5 show on the radar).

## Testing

- **Before every commit**, in this order: `npm run build` → `npm run typecheck` → `npm run lint` → `npm test`. Build first: it generates the `PageProps` types typecheck needs.
- **Unit tests** (Vitest, `npm test`; `npm run test:watch` while working): `src/**/*.test.ts`, next to the code they cover. No network and no real keys — mock `fetch` with `vi.stubGlobal` and `groq-sdk` with `vi.mock`.
- **Database tests** (pgTAP, `npm run test:db`): `supabase/tests/*.test.sql`, run by `supabase test db` against the local Supabase stack (`npx supabase start`, needs Docker Desktop), never the live project. Each file runs in one transaction and rolls back; act as a user with `set local role authenticated` + `set local request.jwt.claims = '{"sub": "..."}'`. Run whenever a migration or RLS policy changes.
- **What gets a test:** every new pure-logic module, every bug fix (a test that fails without the fix), and every migration that touches RLS or constraints (a case in `supabase/tests/rls.test.sql`).

## Decisions log

| Date | Decision | Why |
|---|---|---|
| 2026-09-11 | Supabase Postgres + pgvector in one database | Relational data, RLS and vectors in one place; no separate vector store to sync |
| 2026-09-11 | `vector(1024)` everywhere; `chunks.embedding_model` recorded | Under pgvector's 2000-dim HNSW limit; allows incremental re-embedding later |
| 2026-09-11 | Dedup sources on `url_canonical` | The same article with tracking params must be one source |
| 2026-09-11 | `ingest_status` separate from reading `status` | A half-ingested row must be distinguishable from an unread one, and retryable |
| 2026-09-11 | `chunks.user_id` denormalized; `sources.fts` as a generated column | Cheap RLS on the hottest table; FTS rankable for hybrid retrieval |
| 2026-09-11 | Synchronous ingest in the route for now | Simple and fits time limits at realistic lengths; move to a job queue when it doesn't |
| 2026-09-11 | Jina Reader for extraction; Cohere embed-v4.0 for embeddings | Full-text markdown from any URL; strong embeddings at 1024 dims |
| 2026-09-11 | Classification moved from Claude to Groq; model `gpt-oss-120b` | Provider switch; llama-3.3-70b wasn't available on this Groq account |
| 2026-09-12 | Compounds extracted during classify, uncapped, deduped on `lower(name)` | Product radar built from ingested sources; same pattern as topics |
| 2026-09-12 | `interest_rating = 0` means de-listed | Distinguishes "dismissed" from "never looked at" |
| 2026-09-12 | `source_type` split into scientific / non-peer-reviewed / white paper | "article" mixed peer-reviewed papers with news coverage |
| 2026-09-18 | PWA share target + async ingest via `after()` (202 response) | Two-tap mobile capture without waiting on the pipeline |
| 2026-09-19 | Wikipedia extract fetched lazily on first product view, cached on the row | Works for existing compounds and keeps ingest fast |
| 2026-11-14 | Reprioritized toward commercial signals and a theses table; executing S1 to S3 | Shift from a library of papers to commercial signals and testable calls |
| 2026-11-14 | Compound extraction is its own stage over the full text, in ~16K-char batches, run after the response | classify read only the first 12K chars; full text takes minutes under Groq tokens-per-minute limits |
| 2026-11-14 | End matter (references, "About {Company}", forward-looking statements, related links) excluded for every source type | Boilerplate inflated compound counts; press releases and news matter as much as papers |
| 2026-11-14 | Compounds dedupe on PubChem CID, falling back to `lower(name)`; a CID is accepted only if the name is one of its synonyms | Synonyms split counts; short names like "PHA" can match the wrong compound |
| 2026-11-14 | `compound_lookups` cache is shared, not owner-scoped | Public PubChem data; each name is looked up once |
| 2026-11-14 | Existing duplicates merged via a reviewed flow; de-listed vs rated decided per merge | Merges can't be undone |
| 2026-11-14 | `theses` + `thesis_sources` (stance: supports / contradicts / context) | Record calls with a review date and accumulate evidence for and against |
| 2026-11-14 | Dropped `theses.confidence` | A numeric confidence wasn't useful; the claim, change-my-mind and linked evidence carry the signal |
| 2026-11-14 | Thesis source suggestions: embed the claim, `match_chunks`, best passage per source; linked only when a stance is picked | Connect new theses to the existing library without unreviewed links |
| 2026-11-14 | Feed "Commercial" query type: Jina Search restricted to wires and trade press, plus deal terms | Open-web search buried commercial signals |
| 2026-11-14 | "News (open web)" results exclude the commercial sites | Keep News and Commercial queries from spending results on the same publications |
| 2026-11-14 | Compounds tagged industrial / pharma / both; radar toggles between them | Commercial ingredients and pharma starting materials are separate markets to track |
| 2026-11-14 | Junction-table links require owning both sides, on insert and update (`source_product_ideas`, migration 017) | Re-extraction upserts links; without an update policy RLS rejected them |
| 2026-11-15 | Groq request size derived from `GROQ_TPM_LIMIT` (input + `max_tokens` must fit); split and retry on 413 | Free tier rejects any single request over 8000 tokens; fixed-size batches lost compounds |
| 2026-11-16 | Vitest unit tests + pgTAP database tests; status moved from CLAUDE.md to `PROGRESS.md` | Guard fixes against regressions; keep CLAUDE.md to durable rules |
| 2026-11-16 | Feed web results must be individual, dated articles: listing pages (homepages, category / tag / archive / search pages) dropped by URL and title; undated results dropped | Category pages and homepages crowded out articles; an article has a title and a publish date |
| 2026-11-16 | Feed items classified by commercial signal (funding, partnership, acquisition, product launch, offtake / supply, capacity, regulatory, setback, research, market analysis) from title + snippet; the signal follows the item onto the source when ingested (018, 019) | Deal articles worth reading often name no compound; tags travel with the article into the library |
| 2026-11-16 | Products get a molecule class (small molecule, protein, enzyme, …); descriptions chosen by class: PubChem for small molecules, Wikipedia only on an exact-title match for a generic name, else the source's own description (020) | Wikipedia search on the brand "Sweelin" returned the composer Sweelinck; proteins and brands rarely have a PubChem or Wikipedia entry |
| 2026-11-16 | Descriptions are refreshed per product with a Refresh button, not reset in bulk | Most cached descriptions are fine; fix the wrong ones where they're noticed |
| 2026-11-16 | `product_aliases`: every name a compound goes by (names, brands, abbreviations, PubChem synonyms), unique per user; new mentions match on CID, then any alias (020) | A later source using only a brand name must land on the same product page |
| 2026-11-16 | Product header = the generic name used by the most sources (counted from `source_product_ideas.names_used`), never a brand unless nothing else exists; can be pinned by hand | Show the most common term; counting per link keeps re-extraction from inflating counts |
| 2026-11-16 | Production route (method, detail, evidence URL) stored per source–compound link; found from the article, else by a deep dig at ingest: up to 3 relevant article links, then one web search per compound, at most 5 pages, quote-verified | Different producers make the same compound different ways; the route is often on the company's page, not the article |
| 2026-11-16 | GRAS notice scraping deferred to the roadmap | Logged as a next step |
| 2026-11-16 | Major decisions are logged in CLAUDE.md as they're made, not only on request | Keep the log current |
| 2026-12-04 | Competitive Intelligence page created as the home for competitor tools (GRAS scraper, sitemap monitor); GRAS moved off the feed | Competitor tracking is a separate workflow from source discovery |
| 2026-12-04 | Product market intel (market size, suppliers / buyers / developers, applications) researched on demand per product (plus a `/maintenance` bulk run for rated products), not at ingest; every item quote-verified against its page; at most 8 pages per run (021) | Groq free-tier budget; report figures and company claims need evidence |
| 2026-12-04 | Market size shown as the range across recent estimates (last 3 years), never averaged; each estimate listed with publisher and link; parent-category figures used and labelled when the product has none | Report firms define markets differently; niche compounds rarely have their own report |
| 2026-12-04 | `companies` is its own owner-scoped table (matched on a normalized name, legal suffixes dropped), shared by products and future structured events | One company across products and events |
| 2026-12-04 | Suppliers and buyers found by ingest or research go straight onto the product page (removable), not into a review queue | Every entry carries its evidence; review queues pile up |
| 2026-12-04 | Page reading + quote verification shared in `src/lib/research/page-reader.ts` | Production routes and market research use the same "only what the page says" check |
| 2026-12-10 | `/products` is the home for triaging and comparing products (search over aliases, rate inline, restore de-listed); every non-de-listed compound links to its product page | Unrated compounds were only reachable from their source; de-listing couldn't be undone |
| 2026-12-10 | A product's sources are shown as an activity timeline (publish date, else capture date; signal badge; the source's quote about the product) | See what's happening to a compound over time, not just which articles mention it |
| 2026-12-10 | Every command list after a push includes the full sequence (checkout, pull, install, db:push, db:types, dev) | A per-push list missed migration 021 when two pushes were pulled together |
| 2026-12-10 | Pages detect "database missing a migration" errors (undefined column / table / function) and show a "run `npm run db:push`" notice instead of crashing or showing not-found | The Products page crashed and product pages claimed "not found" when 021 wasn't applied |
| 2026-12-10 | Companies live on the Competitive Intelligence page (directory of companies with the products they supply / buy / develop); company detail pages will go there too | Companies are competitor and customer intelligence, not a separate area |
| 2026-12-10 | Market-size figures are verified against the page: each value's unit comes from how the page writes that number (the model's unit is only a tie-break), figures and growth rates the page doesn't contain are dropped, and same-page estimates ~1000x apart keep the smaller | A page's "USD 236 million" was read as $236B (allulose) and the two were collated into one range; the opening-words quote check couldn't catch a wrong unit |
| 2026-12-10 | `/maintenance` steps are numbered and ordered: merge → tag markets → classify categories → re-extract → research | They're meant to run in order; research uses brands collected by re-extraction |
| 2026-12-10 | Roadmap reprioritized: company newsrooms → GRAS scraper → product page follow-ups (quick wins first) → scheduled feed refresh → sitemap monitor → event extraction → trend view → chat | Commercial and competitor sources and day-to-day product work come before the events / trend / chat layers |
| 2026-12-11 | A followed company newsroom is a feed query of type `newsroom` (`company_id`, `feed_url`, `seen_urls`; one per company), followed from the Companies directory (022) | Reuses Run, Refresh all, last run, signal tagging and the future scheduled refresh |
| 2026-12-11 | Newsrooms are read through their RSS / Atom feed when one is found, else the listing page via Jina Reader (same-site or wire article links) | Feeds give exact titles and dates at no Jina cost; most newsrooms have no feed |
| 2026-12-11 | A newsroom URL is pasted or found (usual paths on the company site, then one web search) and confirmed by hand; no Groq | Cheap, and a wrong newsroom floods the feed |
| 2026-12-11 | A newsroom's first read adds only posts dated in the last 180 days; later reads add posts not in `seen_urls` (undated included); every post seen is remembered | Avoids a backlog of old posts; "new on the page" is the evidence an undated post is recent |
| 2026-12-11 | A newsroom run with no recognisable posts reports "No posts found" (counted as `emptyNewsrooms`, not an error); a run where every post was seen before reports "No new posts" | The two mean different things: a wrong or JavaScript-built page versus a quiet newsroom |
| 2026-12-11 | Company pages at `/competitive-intelligence/company/[id]` (newsroom, products by role with evidence, citing sources); company names on product pages and in the directory link to them; notes deferred | Supplier and buyer names should lead somewhere; built ahead of the rest of item 3 because the product-page link was asked for now |
| 2026-12-11 | Companies can be followed (`companies.followed_at`, 023), separate from following their newsroom; the directory toggles between Following and All companies | Extraction finds far more companies than are worth tracking |
| 2026-12-11 | Newsroom pages: links matched across lines (whole cards), Jina's links summary appended, numeric dates read month-first unless the page shows day-first or that reading is in the future; an empty read explains itself | Tate & Lyle and ADM newsrooms read as "No posts found" although they had recent posts |
| 2026-12-11 | A supplier / buyer / developer added by hand on a product page requires an evidence URL (a page showing its role), stored as `product_companies.evidence_url` | Every company entry should carry evidence, like those found by ingest and research |
| 2026-12-11 | Patent scraper added to the roadmap after the GRAS scraper | Patent filings signal what competitors are working on |
| 2026-12-11 | Newsroom cards with an empty overlay link are read from the lines below the link; a date written beside a post beats a date inside its title or slug words (only a /YYYY/MM/DD/ path date beats it); a newsroom address that redirects to the home page is refused at follow time | Tate & Lyle posts came out undated (dropped on the first read), and "Results … 30 September" / "Release results on November 3" took the wrong date |
| 2026-12-11 | A newsroom page read with no dated posts is read once more with `X-No-Cache` and `X-Timeout: 30`; outside the newsroom's own path, a link needs a 4-word slug, digits or a news-section parent to count as a post | ADM's investor site loads its list by JavaScript and Jina sometimes captured it before it loaded; its menu pages passed as posts |
| 2026-12-11 | GRAS notices: page 1 of FDA's GRAS Notice Inventory (newest 50, pending included) plus each new notice's FDA page, by direct fetch, on a "Check GRAS notices" button; stored per user in `gras_notices` (024) | Server-rendered HTML; the Excel export errors and Jina blocks the host; pending notices are the earliest signal |
| 2026-12-11 | A GRAS notice whose notifier is a known company (name, or its parent for a regional subsidiary) is recorded on it; an unknown notifier is added (company and product) only if Groq puts the substance in the same product family as a rated product; else it's only listed | Your call: track known companies fully, and only new entrants near products you care about |
| 2026-12-11 | GRAS notifiers are always linked as **developer** (`product_companies.found_by 'gras'`, evidence = the FDA notice page); products created from notices are unrated | A GRAS notice shows regulatory work, not sales; new products go to `/products` for triage |
| 2026-12-11 | Product class map: the user's end-use tree committed as `src/lib/product-classes/tree.json` (versioned, not seeded); classes added from review are stored per user (`product_class_additions`) and merged in; class ids are text, checked by the app (025) | The base map is the user's design and changes with the code; additions come from GRAS review |
| 2026-12-11 | GRAS inclusion = watched classes: an unknown notifier is added (company and product) only when its notice's class, or an ancestor, is watched (`watched_product_classes`); replaces "same family as a rated product" | Your call: interest is a class you mark, not ratings |
| 2026-12-11 | A GRAS notice below 0.70 confidence, or with a proposed new class, goes to a review queue on `/maintenance` (use a class / add a class / dismiss); nothing is added until reviewed | Your threshold: uncertain classifications and gaps in the map need a human decision |
| 2026-12-11 | Products can hold several classes (`product_idea_classes`, with confidence and `assigned_by` model / manual); classified by a `/maintenance` backfill and after compound extraction; `product_ideas.classified_at` marks products the model has seen; manual edits are never replaced | Your call: backfill plus classification at extraction; one product often serves several end uses |
| 2026-12-11 | "Product Class Tree" page (`/product-class-tree`, nav after Products) visualizes the merged tree with counts, watch toggles and search | You asked for a page to see the classifier tree stored in the JSON |
| 2026-12-11 | Watched classes dropped (026): a GRAS notice from a new notifier is added (company and product) at ≥ 0.70 confidence that it belongs on the tree, in an existing class; 0.40–0.70 (or a proposed class) goes to review; < 0.40 is ignored and not stored, so the next check re-analyzes it. A known notifier skips all of this | Your call: everything on the tree is tracked; uncertain ones get a human look; the rest cost nothing to retry |
| 2026-12-11 | `gras_notices` stores only tracked notices and those awaiting review; deleting a product deletes its notices (FK on delete cascade), and deleting from review deletes the notice, so either can be picked up again | Your call: deleting stops tracking, and a later search may find it again |
| 2026-12-11 | Groq's notice confidence means "belongs on the tree (a class, or a close class the tree should add)", not "this exact class is right" | Inclusion is about fitting the tree; the class itself is shown and editable |
| 2026-12-11 | Product pages get Delete beside De-list | Delete is how a product stops being tracked; De-list keeps everything |
| 2026-12-11 | A company can be added by hand from its homepage URL (Competitive Intelligence); it's created and followed at once, then profiled in the background (`after()`, `profile_status`); same-site or same-name companies are refused (409) (027) | Your call: add companies to track without waiting for a source to mention them |
| 2026-12-11 | Company profile = description + headquarters only (no founded year or business type), each kept only with a quote from the company's own pages; read from the homepage plus up to 4 same-site pages picked from its links (Products, About, Technology); a field edited by hand is never replaced by a refresh | Your call on the fields; the quote rule matches market intel |
| 2026-12-11 | Products found on a company's website: one already in Mendel is linked at once; a new one is gated by the class tree like GRAS (plan A: ≥ 0.70 in an existing class added, 0.40–0.70 or a proposed class to a review queue on `/maintenance`, < 0.40 ignored); links are `found_by 'company_profile'` with the page as evidence; one web search fallback when the site names none | Your call (plan A): the tree decides what gets tracked; existing products are already tracked |
| 2026-12-11 | A newsroom found during profiling is only suggested (`companies.suggested_newsroom_url`), followed on a click | A wrong newsroom floods the feed; same rule as Find |
| 2026-12-11 | Product find-or-create (CID / alias), the tree decision and the review class choice are shared modules (`product-match.ts`, `product-classes/decide.ts`, `product-classes/review-class.ts`) used by GRAS and company profiles | One matching and gating rule for every way products enter |
| 2026-12-11 | The day a product is added to Mendel (`product_ideas.created_at`) is an activity: it counts toward last activity and is an "Added to Mendel" timeline entry naming what added it (the source, GRAS notice or company-website link recorded within 10 minutes of creation) | Your call: products from GRAS notices and company sites have no sources, so they showed no activity |
| 2026-12-11 | A family of products ("fatty acids", "probiotics", "protein ingredients") is never a product. A word check (`category-check.ts`: plural family noun with only generic words in front, or a class name on the tree → category; a specific modifier → possible) runs on ingest, GRAS and company-site products; the company-site prompt marks families (`level`), and the class classifier flags them (`family`) | C16 Biosciences added "fatty acids" and "fatty alcohols"; Novonesis queued probiotics, prebiotics, synbiotics and protein ingredients |
| 2026-12-11 | Categories are dropped (ingest, company sites) or sent to review (GRAS); a possible category never goes straight in from a company site, it goes to review with a badge (`company_product_reviews.reason`, 028) | Clear families cost nothing to drop; borderline names need a human |
| 2026-12-11 | A company site naming only families gets one web search led by those family names, reading up to 2 top pages for specific products | Your call: one search, 2 top pages |
| 2026-12-11 | Existing category-like products are cleaned up on `/maintenance` (Delete, or Keep → `product_ideas.category_checked_at` so they aren't listed again) | Products already in the library need the same rule, reviewed |
| 2026-12-11 | The last GRAS check (time, one-line result or error) is stored per user in `gras_checks` (029) and shown above the notices list | The list persists between checks, so it needs a staleness cue; a check that finds nothing new writes no notice |
| 2026-12-11 | Product page curation ideas (add/delete market estimates, edit/remove production routes, inline description edit, "Same as…" merge) dropped from the roadmap | Your call: not needed |
| 2026-12-11 | Thesis development tabled (theses ↔ products links, "New thesis about this product"); roadmap: newsroom and add-company live checks → watch a product → company notes / expert brief / research freshness / radar → patent scraper → scheduled refresh → sitemap monitor → event extraction → trend view → chat | Your call: focus on commercial and competitor tracking first |
| 2026-12-12 | `npm run db:push` and `db:types` connect through Supabase's transaction pooler (port 6543) via `scripts/db-remote.mjs`, with the password from `SUPABASE_DB_PASSWORD` (never in the repo); Supabase CLI updated to v3 (commands need `--remote` for the live project) | The session pooler (5432) times out from the user's PC on every network tried; 6543 works |

## Working with me

### User preferences

- Whenever Claude pushed commits this session, end with the full command
  list, every time, in this order, whether or not that push needs each step.
  The user may pull several pushes at once, so a list tailored to the last
  push can miss a migration or dependency; every step is safe to re-run
  (`npm install` and `npm run db:push` do nothing when nothing is new):
  1. `git checkout src/lib/types/database.ts` — the user runs
     `npm run db:types` locally against their live Supabase project, which
     rewrites this file to differ from Claude's hand-committed version;
     leaving that local diff in place blocks the next `git pull`. Discard
     it first.
  2. `git pull` — never assume this is implicit or obvious; state it
     explicitly every time, even though it seems basic.
  3. `npm install`
  4. `npm run db:push`
  5. `npm run db:types`
  6. `npm run dev` to start the server — always the final step.
- State the command list as just the commands to run — no note about which
  ones were skipped or why something wasn't needed (e.g. don't add "no
  npm install needed, no new dependencies"). Silence on a command is enough.
- The user develops on a Windows PC (terminal, not Mac). Give shell
  instructions in PowerShell/CMD form, not macOS/Homebrew commands.

### Progress and wrap-up

- At each milestone (a feature, fix or migration landed, or a question opened or answered), update `PROGRESS.md`: done / next / open questions, plus its "Last updated" date.
- Append major decisions to the decisions log as they're made, in the same commit as the change. Never delete old decisions, and never put session status in CLAUDE.md.
