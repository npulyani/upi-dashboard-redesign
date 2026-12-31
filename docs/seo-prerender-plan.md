# SEO foundation: pre-rendering, metadata, sitemap

Status: steps 1 and 2 shipped 2026-12-31 (PR #60). Steps 3 to 6 built the same day on
`feat/seo-prerender`. Still to check after deploying: that GitHub Pages serves
`/dashboard` directly.

Changes from the plan while building:

- The start-up wait is 8 seconds, not 4, and ends early if the visitor uses a control.
- Entrance animations are off on the first page, or they would hide content that is
  already visible and then replay.
- Chart areas already had fixed heights.
- A circular ingested twice under one number (OC 234) gets one page, so no database
  cleanup is needed first.
- Circulars without a summary are left out of the sitemap, like apps with little data.

Measured on a throttled phone profile: layout shift fell from 0.28-0.45 to 0-0.05, and
content appears at about 0.4s instead of 1.2-5.1s.

## Goal

Every public URL returns HTTP 200 with its real content, a unique title and
description, and one canonical URL, without needing JavaScript. The app keeps
behaving as it does now once it loads.

Today every URL except `/` returns a 404 with a JavaScript redirect, `/` is an
empty shell, and rendered pages carry Lovable's default social tags.

## Decisions

| Topic | Decision | Why |
| --- | --- | --- |
| Hosting | Stay on GitHub Pages | No migration; pre-rendering fixes the 404s |
| Rendering | React's server renderer at build time, no headless browser | A trial run rendered all 8 page types tried, in 0.2–2.4s each |
| Client start | Keep `createRoot`; do not hydrate | Hydrating needs identical data, and full history is 888 KB per page |
| Homepage | `/` is the canonical overview; `/dashboard` points to it | `/` is the URL seen in search today |
| Failed data fetch | Fail the build | The last good site stays live instead of publishing blank pages |

## Pages

| Type | Count |
| --- | --- |
| `/` and `/dashboard` (same content) | 2 |
| All apps, year, spending, milestones, circulars list | 5 |
| App pages | 142 |
| Circular pages | 252, or 255 after step 1 |

31 apps have under 6 months of data. Render them all, but leave those 31 out of
the sitemap so it doesn't promote thin pages.

## Steps

### 1. Fix duplicate circular numbers

OC 97, OC 99 and OC 234 each match two rows, but `fetchCircularByKey` used
`.maybeSingle()`, which errors on two matches, so those pages said "not found".
The earliest row now keeps `/oc-<n>`; the other opens at `/id-<id>`. List, search
and related links agree through `CircularFamily.keyFor`. The search corpus did not
need a rebuild.

OC 97 and OC 99 are genuinely different circulars. OC 234 is one circular ingested
twice (ids 125 and 780). The pre-render gives it one page.

### 2. Metadata

- New `src/lib/seo.ts`: one helper returning title, description, canonical, Open
  Graph and Twitter tags. All routes use it.
- Remove the Lovable defaults from `src/routes/__root.tsx` and the duplicate title
  and description from `index.html`. The visible footer credit stays.
- Titles, for example:
  - Home: `UPI Statistics Dashboard: Volume, Value & Market Share (Nov 2026)`
  - App: `PhonePe UPI Market Share & Transactions (Nov 2026)`
  - Circular: `OC 242: UPI Vyapaar Saksham Scheme… | NPCI UPI Circular`
- Circular descriptions come from the existing smart summary, then the subject.
- Months come from the data, never hardcoded. Apps missing from the latest month
  use their own last reported month.
- One branded 1200×630 share image and a favicon. Per-page images come later.
- One H1 per page, by changing the tag on existing headings. No layout changes.

### 3. Pre-render script

New `src/prerender-entry.tsx` and `scripts/prerender.mjs`, run after
`vite build` in `build:static`.

- Shared `src/lib/upi/pageQueries.ts` lists the queries each page needs. The
  script loads them before rendering. This also fixes titles such as "Phonepe",
  which are currently set before the data arrives.
- Share one query cache across pages and cap parallel circular requests.
- Write `dashboard/app/phonepe.html` rather than `phonepe/index.html`, so the URL
  has no trailing slash and matches the router.
- Put page tags in `<head>`, marked so the client can remove them.
- Stop the build if a page is missing its H1, title or canonical, still shows
  "Loading…", or needs a query that isn't in the shared list.

### 4. Client start-up

In `src/main.tsx`:

- Leave the static page visible while the same `pageQueries` load, capped at about
  4 seconds, then let React replace it in one go. Without this, visitors would see
  content, then a loading state, then content again.
- Remove the marked head tags just before React adds its own, to avoid duplicates.
- Links work during the wait because they are plain anchors. Search and toggles
  become active after React starts, as they do now.
- Chart areas get fixed heights in the static HTML. Charts still draw in the
  browser, because Recharts needs a measured width.

Keep `VITE_STATIC_BUILD` and the `RootShell` split: they prevent the earlier
input-focus freeze.

### 5. Sitemap, robots, 404

- The pre-render script writes `sitemap.xml` from the pages it rendered, canonical
  URLs only.
- `public/robots.txt` allows all crawlers and links the sitemap.
- Keep the `404.html` redirect for old URL formats and circulars newer than the
  last deploy.

### 6. Rebuild when data changes

Static pages go stale unless ingestion triggers a deploy. In both ingest
workflows, when `status == 'ingested'`, dispatch `deploy-gh-pages.yml`, adding
`actions: write` to their permissions. This must be an explicit dispatch: pushes
made with the built-in Actions token don't start other workflows.

## Checks

Before merging:

- Every sitemap URL has its own title, one canonical, one H1 and real text in the
  raw HTML.
- With JavaScript on: no flash of loading state, no duplicate head tags, month and
  metric toggles work, circular search accepts focus without freezing.
- Layout shift and main-content load time measured before and after, on mobile size.

After deploying:

- `/dashboard`, `/dashboard/circulars`, an app page and a circular page return 200
  with no redirect.
- Old-style URLs still arrive at the right page.
- A manual ingest dispatch with new data starts a deploy.

## Risks

- **`dashboard.html` beside a `dashboard/` folder.** GitHub Pages should serve the
  file at `/dashboard`, but this is untested here. Check it first after deploying.
  If it fails, move to trailing-slash URLs in the router, canonicals and sitemap.
- **Deploys now need Supabase.** If it's down, deploys fail until it's back. The
  live site stays up.
- **Rankings take time.** Google has to recrawl; expect weeks, not days.

## Rollout

1. PR A: steps 1 and 2. Safe to ship alone and fixes link previews for `/`.
2. PR B: steps 3 to 6 together, since pre-rendering without rebuilds goes stale.
3. Owner: verify the domain in Google Search Console and submit the sitemap.

## Not in this plan

Monthly report pages, the 30% cap explainer, structured data, a methodology page,
per-page share images, `llms.txt`, and the wider layout-shift fix beyond what
step 4 improves.
