# Mendel

Personal research intelligence for industrial biomanufacturing. Mendel captures
URLs, fully ingests them, and turns them into a working picture of the
industry: which compounds matter, who makes and buys them, how big their
markets are, what's happening commercially, and the calls you're making about
where it's all heading.

It serves three goals: building fluency to talk with industry experts, building
conviction about where the industry is going, and producing commercial insight
on biomanufactured products (commercial ingredients first, pharma starting
materials second).

Current status, next steps and open questions live in [`PROGRESS.md`](PROGRESS.md).
Durable conventions and the decisions log live in [`CLAUDE.md`](CLAUDE.md).

## Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16.3 (App Router, React 19, TypeScript) |
| Styling | Tailwind CSS v4 |
| Database | Supabase Postgres + pgvector, RLS on every table |
| Auth | Supabase email/password |
| Extraction | Jina Reader (`r.jina.ai`) |
| LLM | Groq `openai/gpt-oss-120b`: classification, compound extraction, signal tagging, production routes, market research |
| Embeddings | Cohere `embed-v4.0` @ 1024 dims, called directly (`api.cohere.com`) |
| Discovery | OpenAlex (papers), Jina Search (open web, and wires + trade press) |
| Reference data | PubChem PUG REST / PUG View (compound identity, descriptions, uses), Wikipedia REST |
| Hosting | Local dev today; Vercel planned |

## Setup

Run these in PowerShell from the project folder.

```powershell
npm install
Copy-Item .env.local.example .env.local   # then fill in your keys
```

`.env.local` needs `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`SUPABASE_SECRET_KEY`, `GROQ_API_KEY`, `COHERE_API_KEY` and `JINA_API_KEY`.
`GROQ_TPM_LIMIT` is optional (see [Groq limits](#groq-limits)).

Apply the database migrations to your Supabase project:

```powershell
npx supabase login
npx supabase link --project-ref <your-project-ref>
npm run db:push
npm run db:types      # regenerate src/lib/types/database.ts from the live schema
```

`npm run db:push` and `npm run db:types` (`scripts/db-remote.mjs`) connect
through Supabase's transaction pooler (port 6543) using the database
password in the `SUPABASE_DB_PASSWORD` environment variable. `db:types`
falls back to the linked project if that fails, and never leaves the types
file half-written. Set it once for your Windows
user (Dashboard → Project Settings → Database → Reset database password;
letters and numbers are simplest), then open a new terminal:

```powershell
[Environment]::SetEnvironmentVariable("SUPABASE_DB_PASSWORD", "<db-password>", "User")
```

Without it, the push falls back to the linked project's own connection.
The Supabase CLI is version 3: its commands target the local Docker stack
unless given `--remote`; the npm scripts pass it for you.

Without the CLI, run every file in `supabase/migrations/` in order in the
Supabase SQL editor.

Then start the app:

```powershell
npm run dev
```

Sign up at `/`. Supabase enables email confirmation by default: either click the
link in the confirmation email or turn confirmations off under
**Authentication → Sign In / Providers** for local development.

## Updating after a pull

Run the whole sequence every time, even if only one step seems needed: several
pushes may arrive in one pull, and every step is safe to re-run (`npm install`
and `npm run db:push` do nothing when nothing is new).

```powershell
git checkout src/lib/types/database.ts
git pull
npm install
npm run db:push
npm run db:types
npm run dev
```

`npm run db:types` rewrites `src/lib/types/database.ts` from your live project,
so your copy differs from the committed one; discarding it first keeps
`git pull` from being blocked. If a page says your database is missing a
migration, `npm run db:push` was skipped or failed.

## Using Mendel

### Dashboard (`/dashboard`)

- **Capture:** "Manual Source Upload" ingests any URL.
- **Search and filter** the library: ranked full-text search plus filters for
  source type, reading status, topic, interest rating, reading time and date.
  Filters live in the URL, so a filtered view can be bookmarked.
- **Quick actions** on every source card: reading status, interest rating,
  note, collections.
- **Tiles:**
  - **Funding Opportunities:** manually tracked grants. Full view at `/funding`.
  - **Product Idea Radar:** rated products, with an Industrial / Pharma toggle.
  - **Web-Scraped Sources for Review:** new items from the Sources Feed, with
    their signal tag, ready to dismiss or ingest.

### Sources Feed (`/feed`)

Saved queries discover new sources:

- **Academic (OpenAlex):** scholarly papers.
- **News (open web):** Jina Search, excluding the commercial sites.
- **Commercial (wires & trade press):** Jina Search restricted to the
  press-release wires and trade publications in `src/lib/feed/commercial-sites.ts`,
  with deal terms added.

Each query type shows a suggested structure and example as you add it.

- **A new query runs on its own** as soon as you add it. Each query has a
  **▶ Run** button, and shows when it last ran ("Dec 10, 3:42 PM (2 h ago)",
  or "Never run"). **↻ Refresh all queries** runs every enabled query.
- **Only individual, dated articles** come through. Homepages and category,
  tag, archive, search and section pages are dropped, and so are pages with
  no findable publish date. The date is shown on each item.
- **Signal tags:** every item is tagged with the commercial signal it most
  likely carries: Funding, Partnership, Acquisition, Product launch,
  Offtake / supply, Capacity / scale-up, Regulatory, Setback, Research,
  Market analysis or Other. Each tag comes with a one-line note on what
  happened. Filter the feed by signal.
- **Ingest** an item with one click (with a progress spinner). Its signal tag
  and note follow it onto the source.
- **Company newsrooms** followed on Competitive Intelligence show up here as
  "<Company> newsroom" queries, and their posts are labelled with the
  company. Filter items by query type.

### Products (`/products`)

A table of every compound found in your sources, rated or not.

- **Search** by any name a product goes by: generic names, abbreviations,
  brand names.
- **Filter** by status (rated / unrated / de-listed), market (industrial /
  pharma / untagged), molecule category and product class (a class includes
  the classes under it; `/products?class=<id>` opens filtered).
- **Sort** by interest, market size, growth rate, suppliers / buyers,
  number of sources or most recent activity.
- **Rate** inline, and **Re-list** products you de-listed.

### Product Class Tree (`/product-class-tree`)

The product class map: biomanufactured products by commercial end use
(Food, Beverage & Nutrition › Infant & Medical Nutrition › Human Milk
Oligosaccharides, …), from `src/lib/product-classes/tree.json` plus classes
you added from the GRAS review queue.

- One card per end-use branch; sub-classes as a collapsible outline, with
  examples, notes and "see also" links to related classes.
- Product and GRAS notice counts per class, including the classes under it.
- Search by class name or example ("casein" → Dairy Proteins).

### Product page (`/product/[id]`)

**Delete** removes a product and everything attached to it, its GRAS
notices included, so a later GRAS check or extraction can add it again.
**De-list** hides it and keeps everything.

- **Header:** the generic name most sources use. Never a brand unless nothing
  else exists. Any alias can be pinned as the header instead.
- **Controls:** interest rating (or Re-list if de-listed), market tag
  (industrial / pharma / both) and molecule category (small molecule,
  oligosaccharide, peptide, protein, enzyme, nucleic acid, polysaccharide,
  lipid, polymer, biomass, mixture, other). De-list hides a product without
  deleting it.
- **Summary strip:** approximate market size and growth rate, suppliers /
  buyers found, number of sources and latest activity. Your notes sit
  directly below.
- **Description,** chosen by molecule category:
  - PubChem for small molecules;
  - Wikipedia only when one of the product's generic names has its own
    article (brand names are never looked up);
  - otherwise the description written from the source.

  ↻ Refresh looks it up again.
- **Market:** "Research market" researches the web for market size, growth
  rate and main regions (see [Product research](#product-research)).
  - The summary shows the range across recent estimates, never an average,
    with the largest region highlighted.
  - The table lists each estimate with its publisher and link.
  - When the product itself has no published market size, figures for its
    parent category are used and labelled as category-level.
- **Also known as:** every name, brand and abbreviation sources have used,
  with how many sources used each; PubChem synonyms are collapsed. A new
  source using any of these names links to this product. Remove a wrong
  alias with ×.
- **How it's made:** production routes per source (natural extraction,
  precision fermentation, chemical synthesis…), each with a link to the page
  that says so.
- **Applications:** grouped by category, each with its evidence, removable.
- **Suppliers and buyers:** suppliers, buyers and developers, each with a
  detail and evidence. Each company links to its page on Competitive
  Intelligence. Remove with ×, or add a company by hand; a company added by
  hand needs a URL to a page showing its role, shown as its evidence.
- **Activity:** every source that mentions the product, newest first. Each
  shows its date, its signal tag and what it said about the product. Filter
  by signal. An **Added to Mendel** entry marks the day the product was
  added and what added it (a source, a GRAS notice or a company's website);
  that day also counts as the product's latest activity when nothing newer
  exists.

### Source page (`/source/[id]`)

Summary, topics, compounds with their context (rate them or open their product
page), source type and signal pickers, similar sources, collections, notes, and
links to theses.

### Theses (`/theses`)

Record calls about where the industry is going: a claim, what would change your
mind, and a review date. Theses are sorted by review date, and open ones past
it are flagged overdue. Resolving one (confirmed / refuted / unresolved)
records a note and the date. On any source page, link the source to a thesis
as supporting, contradicting or context, so evidence builds up on each call.
Saving a thesis also suggests related sources from your library: the claim is
embedded and matched against every chunk. Nothing is linked until you pick a
stance.

### Competitive Intelligence (`/competitive-intelligence`)

The home for competitor tracking.

- **Companies:** every company found in ingested sources or by market
  research, with the products it supplies, buys or develops (each linked to
  its product page). Search by company or product name, and filter by role.
  De-listed products are left out.
- **Following / All companies:** follow the companies you track with
  ☆ Follow (here or on the company's page; separate from following its
  newsroom), then switch the directory between **Following** and **All
  companies**.
- **Add company:** **+ Add company** takes a homepage URL (name optional).
  Mendel checks the address loads and isn't a company you already have,
  creates and follows the company, and opens its page while it reads the
  site in the background: the homepage plus up to 4 of its pages (Products,
  About, Technology). It fills in a **description** and **headquarters**
  (each with the page it came from), suggests the company's **newsroom**
  (Follow newsroom to confirm), and finds the **products** it sells or is
  developing. A product already in Mendel is linked straight away; a new
  one is added when Groq is at least 70% sure it belongs on the class tree,
  sent to review on `/maintenance` at 40–70%, and ignored below 40%.
  Families of products ("probiotics", "fatty acids", "protein
  ingredients") are never added; they're named in the run's notes. When the
  site names no specific products, one web search (led by the families it
  names) reads up to 2 top pages for them.
- **Company pages:** click a company's name (here, or under Suppliers and
  buyers on a product page) to open its page. It shows the profile (Edit,
  Refresh profile; hand edits are kept), the newsroom (follow, run, latest
  posts with signal tags), products by role with evidence, and the ingested
  sources that cite the company.
- **Follow a newsroom:** on any company, "+ Follow newsroom" takes the
  company's press page. Paste its URL (or its RSS feed), or click **Find**:
  it tries the usual paths on the company's website, then one web search,
  and you pick the right page. Use the page that lists dated posts (e.g.
  `tateandlyle.com/articles/all`, `investors.adm.com/news`); an address that
  redirects to the home page is refused.
  - New posts go to the Sources Feed, signal-tagged.
  - The first read adds posts from the last 180 days; after that, only new
    posts.
  - Each followed newsroom shows whether it's read through RSS or the page,
    when it last ran, **▶ Run** and **Unfollow**. A run says "No posts
    found" when the page or feed has no posts it can recognise, and "No new
    posts" when everything was seen before. "No posts found" also says why:
    how many links the page had and why they were left out. A first read
    that found posts but couldn't date them says so.
- **GRAS notices:** **Check GRAS notices** reads the newest 50 notices in
  FDA's GRAS Notice Inventory (pending ones included) and the FDA page of
  each one not stored yet. Each notice is then:
  - recorded on its company when the notifier is already in Mendel (a
    regional subsidiary such as "Novozymes North America" counts as
    Novozymes), with no class check;
  - otherwise rated by Groq for how sure it is that the product belongs on
    the product class map:
    - **70% or more**, in an existing class: added, company and product;
    - **40–70%**, or a class the tree is missing: sent to review on
      `/maintenance`;
    - **below 40%**: ignored and not stored, so the next check looks at it
      again.

  Deleting a product deletes its GRAS notices, and deleting a notice from
  the review queue removes it, so a later check can pick either up again.

  Notifiers are linked to the product as **developer**, with the FDA notice
  as evidence, and products created this way are unrated. Later checks
  update FDA's letter (Pending → "FDA has no questions"). Company pages list
  their notices. A line above the button shows when FDA was last checked
  and what that check found (or why it failed).
- **Planned:** a patent scraper, and a competitor sitemap monitor that flags
  new, removed or changed pages as possible signs of internal work.

### Maintenance (`/maintenance`)

One-off and bulk data jobs, each scoped to your session. Run them in order;
a step with nothing left to do says so.

- **Review GRAS notice classes** (at the top, ongoing): notices the model
  was 40–70% sure belong on the class map, or for which it proposed a class
  the tree is missing. Approve one in a class (or add the class and
  approve) to enter its product and company, or delete it.
- **Review products from company websites** (ongoing): products found by
  Add company or Refresh profile that the model was 40–70% sure belong on
  the class map, or that need a new class. Approve one to add the product
  and link the company, or delete it. Items whose names read like a family
  of products carry a "Looks like a category" badge.
- **Products that look like categories** (ongoing): products already in
  Mendel whose names read like a family of products. Delete them, or Keep a
  real product so it isn't listed again.

1. **Merge duplicate compounds:** reviewed before anything is written.
2. **Tag compounds** as industrial / pharma.
3. **Classify molecule categories** for existing compounds.
4. **Classify products into the class map** (rated first, de-listed
   skipped). New products are classified after extraction.
5. **Re-extract compounds** from sources' full text. This covers sources read
   the old way, failed or partial extractions, and anything extracted before
   brands, categories, production routes, companies and applications were
   collected.
6. **Research rated products:** bulk market research, highest-rated first.

### Mobile capture (Android)

Mendel is a PWA you can install from Chrome on Android. Once installed, it
appears in the Android share sheet, so you can capture any URL in two taps.

1. Open Mendel in Chrome on your phone and sign in.
2. Browser menu → **Add to Home Screen**.
3. Share any page to **Mendel**. `/capture` opens with the URL filled in.
   Submit with an optional rating and note. The server responds at once (202),
   and the pipeline runs in the background.

To test a local dev server on a phone, expose it through a tunnel:

```powershell
ngrok http 3000
```

Open the ngrok URL in Chrome on the phone. `next.config.ts` allows the
`*.ngrok-free.dev` / `*.ngrok-free.app` origins so hot reload works through the
tunnel.

## How it works

### Ingest pipeline

`/api/ingest` (and feed ingest) runs a URL through discrete stages, one module
each under `src/lib/pipeline/`:

| Stage | File | What it does |
|---|---|---|
| Extract | `extract.ts` | Jina Reader: full text (markdown, with links), title, description, published date |
| Classify | `classify.ts` | Groq: summary, topic tags, source type, author (first 12K characters) |
| Chunk | `chunk.ts` | Paragraph-boundary splitting, ~600 tokens per chunk, with overlap |
| Embed | `embed.ts` | Cohere `embed-v4.0`: one vector per chunk plus the source-level mean |
| Store | `store.ts` | Source row, topics and chunks, through the caller's RLS |
| Similarity | `similarity.ts` | `match_sources`: ≥0.95 cosine marks a duplicate, ≥0.75 related |
| Compounds | `compounds.ts` | Groq over the **full text** in batches, after the response. See below. |
| Production routes | `production.ts` | Deep dig for compounds whose route the article doesn't state. See below. |

**Compounds stage:**
- Skips references, press-release boilerplate and link lists.
- For each compound it records: generic name, brands and abbreviations,
  molecule category, market, the article's stated production route, companies
  named as suppliers, buyers or developers, applications, and the passage it
  came from.
- Matching (`storeCompounds`): by PubChem ID first, then through any alias in
  `product_aliases`. So a later source that uses only a brand name lands on
  the same product.

**Production-route deep dig:**
- Follows up to 3 relevant links from the article, then runs one web search
  per compound still unknown, reading at most 5 pages.
- A route is kept only when Groq quotes a sentence that's on the page.

`ingest.ts` advances `sources.ingest_status` at each step, so a failure partway
is visible on the row (`ingest_error`) and can be retried. Compound extraction
and the production dig run after the response, tracked on
`sources.compounds_status` and `sources.production_status`.

### Feed

`src/lib/feed/run-queries.ts` runs queries. For "Refresh all" it runs every
enabled query; `POST /api/feed/refresh` with `{ queryId }` runs just one.
For each query it:
1. searches OpenAlex or Jina, dropping listing pages (`listing-page.ts`) and
   undated pages (`article-date.ts`);
2. inserts new items, skipping duplicates;
3. stamps `last_run_at`.

Then `signal.ts` tags unclassified items with Groq, using each item's title
and snippet.

**Newsroom queries** (`newsroom.ts`) read the company's RSS / Atom feed when
one was found at follow time (`feed_queries.feed_url`); otherwise they read
the page with Jina Reader. From the page they take article links on the
company's site or a press-release wire, leaving out navigation, listing pages
and files. Links may span several lines (a whole card), and Jina's links
summary is added so links missing from its page text are still seen. A card
written as an empty link with its title and date below it is read from the
lines below. Each post's date comes from a full `/YYYY/MM/DD/` date in its
URL, else the date written beside the link ("08 October 2026", "12/10/2026"
read month-first unless the page writes day-first), else a date in the URL
or the title. A date inside the title or slug ("Results on November 3, 2026")
is what the post is about, so the written date wins over it. Once a page
dates its posts, undated links outside those posts' sections are dropped.
A read with no dated posts (a list loaded by JavaScript, captured before it
appeared) is read once more without Jina's cache, waiting up to 30 seconds.
Real pages are kept as test fixtures in `src/lib/feed/__fixtures__/`.
`selectNewPosts` keeps posts not in `feed_queries.seen_urls`; the first read
keeps only those dated in the last 180 days. A run that finds no posts at all
reports "No posts found" (`emptyNewsrooms` in the run outcome).

### GRAS notices

`src/lib/gras/` reads FDA's GRAS Notice Inventory with a direct fetch
(`fda.ts`: the list's `#summaryTable` and each notice's `#detailTable`).
`run.ts` (`runGrasCheck`) does the rest:

- updates FDA's letter on stored notices;
- reads the pages of notices not stored yet, four at a time;
- matches notifiers to `companies` (`notifier.ts`: agents dropped, parent
  names tried);
- asks Groq to place each new notice, and any earlier notice without a
  class, in the product class map (`src/lib/product-classes/classify.ts`):
  up to 3 classes, a confidence, a proposed new class when nothing fits, and
  the short product name and molecule class, in batches sized to
  `GROQ_TPM_LIMIT`;
- decides each notice (`match.ts`): known company; add (≥ 0.70 in an
  existing class); review (0.40–0.70, or a proposed class); ignore
  (< 0.40); or retry (no answer from Groq). `apply.ts` finds or creates the
  product (CID / alias) and company, links them as developer and gives the
  product the notice's classes. Only tracked notices and those waiting for
  review are stored in `gras_notices`.

`review.ts` resolves a notice from the review queue: approve it in a class
(or a class added for it), which enters it through `apply.ts`, or delete it.

### Company profiles

`src/lib/company-site/`: `create.ts` checks a pasted homepage (normalized to
the site root, loads, no cross-site redirect, no duplicate) and names the
company; `pages.ts` picks the pages to read from the homepage's links;
`extract.ts` asks Groq for the profile fields and products in one call and
keeps only what its quotes support; `run.ts` reads the pages, places the
products (`product-match.ts` to find existing ones, the class tree for new
ones), suggests a newsroom and saves the profile; `review.ts` resolves the
review queue. Saved Tate & Lyle and ADM homepage links
(`__fixtures__/`) keep page picking honest.

### Product class map

`src/lib/product-classes/`: `tree.json` is the base tree; `tree.ts` merges in
the user's additions and computes paths, roll-up counts and search; `classify.ts` is the Groq classifier shared by products and GRAS
notices; `store.ts` loads the merged map and saves product classes (the
`/maintenance` backfill and the post-extraction step in `ingest.ts`).

FDA pages saved as fixtures (`src/lib/gras/__fixtures__/`) keep the parsers
honest.

### Product research

`src/lib/research/` researches one product on demand. It:
1. searches market-report press releases (GlobeNewswire, PR Newswire, Business
   Wire), the open web, and producer and customer pages;
2. reads at most 8 pages, with one Groq call per page extracting market
   estimates, companies and applications together;
3. keeps an item only when its quote appears on that page
   (`page-reader.ts`, shared with the production dig);
4. checks each market figure against the page (`figures.ts`): the unit comes
   from how the page writes that number, and figures or growth rates the page
   doesn't contain are dropped.

Only figures stated in US dollars go into the summary range; others are listed
as written. If no market size is found for the product, it repeats for the
parent category. Compounds with a PubChem ID also get applications from
PubChem's "Use and Manufacturing" section.

### Groq limits

Groq counts each request's input plus `max_tokens` against your
tokens-per-minute (TPM) limit. Extraction and research size every request to
fit `GROQ_TPM_LIMIT` (default 8000, the free tier); a batch Groq still rejects
as too large is split and retried. On the free tier, a long paper takes about
10–12 minutes, and the daily token cap can stall a large backfill until it
resets. A paid tier with a higher `GROQ_TPM_LIMIT` makes both much faster.

### Dashboard search

`/dashboard` is backed by one RPC, `search_sources`
(`supabase/migrations/004_search_sources_rpc.sql`). It does ranked full-text
search over `sources.fts` (title > summary > note > body), every facet filter,
sorting, and offset pagination (30 per page, with a window-function total) in
a single round trip. A source whose topic name matches the query is still
returned, at a lower rank.

## Schema notes

The data model lives in `supabase/migrations/`. Decisions that are cheap now
and expensive later:

- **`vector(1024)` throughout.** This stays under pgvector's 2000-dimension
  limit for HNSW indexes. `chunks.embedding_model` records which model
  produced each row, so a model change can re-embed incrementally.
- **`sources.url_canonical`.** Sources are deduplicated on a normalized URL
  (`src/lib/url.ts`), so tracking parameters don't create duplicates.
- **`ingest_status` is separate from `status`.** `status` tracks reading;
  `ingest_status` tracks the pipeline, so a half-ingested row is retryable
  and never mistaken for an unread one.
- **`chunks.user_id` is denormalized** so RLS on the hottest table is a plain
  indexed check. **`sources.fts` is a generated column**, so it can be ranked
  directly.
- **Compound identity.** `product_ideas` is unique on `(user_id, pubchem_cid)`
  when PubChem resolves the name; a CID is only accepted when the name is one
  of PubChem's synonyms for it. Otherwise it's unique on the lower-cased name.
  PubChem lookups are cached in the shared `compound_lookups` table.
- **`product_aliases`** holds every name a product goes by (names, brands,
  abbreviations, PubChem synonyms), unique per user, so one alias belongs to
  exactly one product. It drives matching.
  `source_product_ideas.names_used` records which names each source used, and
  the header is the generic name the most sources use.
- **Production routes** are stored per source–compound link (`method`,
  `detail`, `evidence_url`), since different producers make the same compound
  differently.
- **`companies`** is one row per company per user, matched on a normalized
  name with legal suffixes dropped. `product_companies` links companies to
  products as supplier / buyer / developer, with evidence, and future
  structured events will reuse it.
- **Company profiles** live on `companies` (description, headquarters,
  `profile_evidence` with the page and quote per field or `{manual: true}`
  for hand edits, `profile_status`, `suggested_newsroom_url`). Products from
  a company's site waiting for review are in `company_product_reviews`.
- **`market_estimates`** keeps each published estimate separately (publisher,
  years, USD values, CAGR, regions, quote). The product page shows the range
  across them, never an average. A product's previous research estimates are
  replaced when it is researched again.
- **Product classes.** The class map's base lives in the repo
  (`tree.json`), so class ids in `product_idea_classes`,
  `product_class_additions` and
  `gras_notices.class_id` are text, checked by the app rather than by foreign
  keys. A product can have several classes; `assigned_by 'manual'` rows are
  never replaced by the model, and `product_ideas.classified_at` marks
  products the model has looked at.
- **`signal_type`** (enum `feed_signal`) is set on feed items by Groq and
  copied to the source when an item is ingested. It's editable on the source
  page.
- **`source_similarities` stores each pair once** (`source_a_id < source_b_id`).
- Vector search goes through the `match_chunks` / `match_sources` RPCs, which
  are `SECURITY INVOKER` so the caller's RLS applies.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit tests (`src/**/*.test.ts`); offline, no keys needed |
| `npm run test:db` | pgTAP database tests (`supabase/tests/`) against the local Supabase stack; run `npx supabase start` first (needs Docker Desktop) |
| `npm run db:push` | Apply migrations to the live project (port 6543, password from `SUPABASE_DB_PASSWORD`) |
| `npm run db:types` | Regenerate `src/lib/types/database.ts` |
| `npm run db:diff` | Diff the local schema against the linked project |

Before every commit: `npm run build` → `npm run typecheck` → `npm run lint` →
`npm test`.

## Security

- `.env.local.example` is committed and must only ever hold placeholders. Real
  values go in `.env.local`, which is gitignored.
- The publishable (anon) key is safe in the browser: RLS is enabled on every
  table and policies are scoped to `auth.uid()`.
- `SUPABASE_SECRET_KEY` bypasses RLS. Any server code using it must filter by
  `user_id` explicitly.

## Roadmap

Done:
- the ingest pipeline;
- the dashboard and library;
- the feed with commercial signals;
- theses;
- product identity (aliases, molecule categories, production routes) and
  market intel;
- the Products page;
- the Companies directory, followed company newsrooms and FDA GRAS notices;
- mobile capture.

Next (see [`PROGRESS.md`](PROGRESS.md) for detail and open questions):

1. A patent scraper on the Competitive Intelligence page.
2. Product page follow-ups:
   - quick wins first: theses linked to products, "watch a product", editing
     market estimates and production routes;
   - then company notes, an expert
     brief, research freshness and a smarter radar.
3. Scheduled feed refresh (newsrooms included).
4. A competitor sitemap monitor.
5. Structured event extraction: dated launches, partnerships, funding,
   offtake, capacity and approvals, linked to companies and products.
6. A trend view built on those events.
7. Chat with citations (hybrid keyword and vector retrieval); currently a
   stub.
