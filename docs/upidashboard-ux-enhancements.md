# upidashboard.com — UX Enhancements Spec (from PostHog analysis)

> **How to use this file:** put it in the repo at `docs/specs/ux-enhancements.md`. Ask Claude Code to read it, explore the codebase, propose a plan, and only then build, one phase at a time.
> Source: PostHog web analytics, 25 Nov – 5 Dec 2026 (about 76 visitors, ~55 after likely bots). The sample is small, so these are directional signals, not proof.

---

## 0. Context for the implementer

- Site: `upidashboard.com`. The main routes seen in analytics are:
  - `/dashboard` (home)
  - `/dashboard/data` (monthly UPI data)
  - `/dashboard/year`
  - `/dashboard/spending`
  - `/dashboard/app/{AppName}` (per-app pages such as PhonePe, Paytm, BHIM)
  - `/dashboard/circulars` and `/dashboard/circulars/{OC number}`
- PostHog is already installed. These custom events exist and **must keep working**:
  - `circular_search_performed` (`query`, `query_type`)
  - `circular_opened` (`oc_number`)
  - `circular_summary_viewed`, `circular_pdf_viewed`, `circular_reference_clicked`
  - `circulars_page_viewed`, `new_circulars_banner_clicked`
  - `metric_toggled` (`metric`: `value` | `volume`)
  - `month_changed` (`method`: `scrubber`, `month`, `year`)
  - `app_viewed`, `context_page_viewed`
- Before writing code, the implementer should **explore the repo**: the framework, the routing, the chart library, the data source for monthly and app metrics, and where circulars data lives. Reuse existing components and styles. Do not add new UI libraries without asking.
- Desktop is about 90% of traffic, but mobile users browse deeper (~4 pages per visitor). Every change must work on mobile.

---

## 1. Home page (`/dashboard`) is a dead end — UI

**Evidence:** 57 of the 96 views of `/dashboard` were the last page in the visit. Only 13 moved on to `/data` and 6 to Circulars.

**Build:**
- Below the hero/KPIs, add a **"Where to next" card row** with 3–4 cards:
  - **Monthly data** → `/dashboard/data`. Show the latest month's headline number, e.g. "Oct 2026: X bn txns".
  - **Latest circulars** → `/dashboard/circulars`. Show a count of new circulars.
  - **App leaderboard** → the top 5 apps by share, each linking to its app page.
  - **Year view / Spending** → `/dashboard/year` and `/dashboard/spending`.
- Every card shows a real data point (a number, date or trend), not just a label.
- Make the global navigation a persistent top bar (or bottom bar on mobile) covering Home, Data, Apps, Circulars and Year, with the current section highlighted.

**Acceptance:**
- Every section can be reached in one click from `/dashboard`.
- Each card fires `home_card_clicked` with `{ card: "data" | "circulars" | "apps" | "year" | "spending" }`.

**Success metric:** the share of `/dashboard` sessions that reach a second page goes from ~40% to >60%.

---

## 2. Circulars get little visibility — UI

**Evidence:** Circulars has 0% bounce (every visitor engaged), but only 8 visitors reached it. The "new circulars" banner was clicked twice.

**Build:**
- Put a **"Latest circulars" module on `/dashboard`** showing the 3 most recent. Each entry has the OC number, title, date and a one-line summary, and links to the circular page.
- Show a **"New" badge** on circulars published in the last 14 days. Show a count badge on the Circulars item in the global nav.
- Replace or improve the current banner: make it inline and dismissible, and include the circular title. Avoid a generic "new circulars" message.
- Show a **"Trending this week"** chip: the circular with the most `circular_opened` events in the last 7 days (OC 163 at present). In phase 1 this can be a static or configured value; computing it is phase 2.

**Acceptance:**
- The latest circulars are visible on the home page without scrolling on a 1366×768 desktop screen.
- The module fires `circular_opened` with an added property `{ source: "home_module" | "trending" | "list" | "search" | "related" }`.

**Success metric:** visitors reaching Circulars go from ~10% of visitors to >25%.

---

## 3. App pages are spokes off `/data` — UI

**Evidence:** the typical path is `/data` → app page → back to `/data` → another app.

**Build (on `/dashboard/app/{AppName}`):**
- **Previous / Next app** controls, ordered by market share rank.
- A **"Compare with…"** dropdown that overlays a second app on the same chart, using the same value/volume metric and date range.
- A **mini leaderboard** sidebar (or a strip on mobile) showing the app's rank and its neighbours (rank ±2), each clickable.
- A breadcrumb: `Data › Apps › PhonePe`.

**Acceptance:**
- A user can view 3 apps one after another without going back to `/data`.
- New events:
  - `app_navigated` `{ from, to, method: "next" | "prev" | "leaderboard" }`
  - `app_compare_added` `{ base_app, compare_app }`

**Success metric:** app pages viewed per session goes up, and `/data` ↔ app back-and-forth goes down.

**Related bug (fix in phase 1):** app and circular URLs are encoded twice, e.g. `/dashboard/app/Airtel%2520Payments%2520Bank` and `/dashboard/circulars/OC%2520163`.
- Find where links are built, probably an `encodeURIComponent` applied to a value that is already encoded.
- Switch to clean slugs such as `/dashboard/app/airtel-payments-bank` and `/dashboard/circulars/oc-163`.
- Add 301 redirects from the old encoded URLs.

---

## 5. Value vs volume toggled back and forth — UI

**Evidence:** users switch `metric_toggled` between value and volume many times, one user about 25 times in a single session. The likely need is to see both together (unconfirmed).

**Build (on `/dashboard/data`, app pages and anywhere else the toggle exists):**
- Default to a **combined view**: volume as bars plus value as a line on a secondary axis. Alternatively, show two small charts side by side with a shared x-axis.
- Add a derived metric, **average ticket size** (value ÷ volume), as a third option or a KPI tile.
- Keep a simple toggle for anyone who prefers one metric at a time. Rename it to a 3-way segmented control: `Both | Volume | Value`.
- Tooltips show volume, value and average ticket size for the hovered month.

**Acceptance:**
- Both metrics are visible at once by default.
- `metric_toggled` gains `both` and `avg_ticket` as possible values.

**Success metric:** `metric_toggled` events per session drop sharply, meaning people no longer need to flip back and forth.

---

## 6. People compare the same month across years — UI

**Evidence:** `month_changed` shows users stepping the slider to Oct 2021 → 2023 → 2024 → 2025 → 2026, and Oct → Sep → … → May within one year. They are building a comparison by hand.

**Build:**
- A **view mode switch** on `/dashboard/data`: `Single month | Trend | Year-over-year`.
  - **Trend:** a line chart over a chosen date range, with presets for 6M, 12M, 3Y and All.
  - **Year-over-year:** pick a month (default: the latest), then show that month for each year as grouped bars or a table, with YoY % growth.
- On the existing single-month view, show **"vs last month"** and **"vs same month last year"** deltas next to each KPI.
- Keep the scrubber, but add keyboard ←/→ support and a "jump to latest" button.

**Acceptance:**
- A user can compare Oct across every year with at most 2 clicks.
- New event: `view_mode_changed` `{ mode: "single" | "trend" | "yoy", range }`.

**Success metric:** `month_changed` events per session fall, and adoption of the YoY and Trend modes rises.

---

## 7. Circular search by number — UI and functionality

**Evidence:** almost every search is a circular number: "163", "OC 163", "OC-163", "oc 100", "192". OC 100/100A/100B were read together. One topic search, "Mcc", showed up. Search is currently logged on every keystroke, so 45 events are really about 10 searches.

### 7a. Functional
- **Normalize number queries:** `163`, `oc163`, `OC 163`, `OC-163` and `oc 163` should all match `OC 163`. Strip the prefix, spaces and hyphens and match on the number. Variant suffixes (A, B) should match too: `100` returns 100, 100A and 100B.
- **Exact-number fast path:** if the query is a clean number that matches one circular, show it first. Pressing Enter opens it.
- **Topic and keyword search** across title, summary and tags, e.g. "MCC", "AutoPay", "credit line", "limit". If no tag data exists, start with a hand-curated tag list stored alongside the circulars data.
- **Related circulars:** on a circular page, list circulars in the same series (100 / 100A / 100B), circulars that reference or supersede it (use the existing `circular_reference_clicked` links if that data exists), and circulars with the same tags.
- **Debounce search analytics:** fire `circular_search_performed` only after 600 ms of no typing, or on Enter or a result click. Never fire it on every keystroke. Add `{ results_count, normalized_query }`.
- Add a `circular_search_no_results` event `{ query }` to find content gaps.

### 7b. UI
- **Search box with suggestions:** show the top 5 matches as the user types, each with the OC number, title and date.
- **Empty state** (before typing): show "Trending", "Latest" and "Browse by topic" chips.
- **Topic filter chips** on the list page, e.g. MCC, AutoPay, Limits, Credit on UPI, Disputes. They work alongside search.
- **Circular page layout:**
  - At the top: the OC number, title, date, status (active or superseded) and topic chips.
  - Then a summary block, with existing `circular_summary_viewed` tracking.
  - Then a "View PDF" button, with existing `circular_pdf_viewed` tracking.
  - Finally a "Related circulars" panel.
- **Shareable clean URLs** (`/dashboard/circulars/oc-163`) with a copy-link button.

**Acceptance:**
- Each of `163`, `OC-163`, `oc163` and `OC 163` returns OC 163 as the first result.
- Typing "100" shows 100, 100A and 100B.
- One completed search produces exactly one `circular_search_performed` event.

**Success metric:** searches per opened circular move towards ~1, and the no-results rate is under 10%.

---

## Suggested phases

| Phase | Scope | Why first |
|---|---|---|
| 1 | URL encoding fix (3), search normalization and debounce (7a), home "Where to next" cards (1) | Bug fix plus quick wins with the biggest effect on navigation |
| 2 | Circulars on home and trending (2), combined value/volume chart (5), app next/prev and leaderboard (3) | Surfaces the most engaging content and cuts toggling |
| 3 | YoY and Trend modes (6), app compare (3), topic tags and related circulars (7) | Bigger data and UI work |

## Out of scope / guardrails
- Don't remove or rename existing PostHog events. Only add new properties or new events.
- No new paid services. Ask before adding dependencies.
- Keep the current visual design language. This spec covers layout and flow, not a rebrand.

## After shipping (measurement)
Re-run the same PostHog analysis 2–3 weeks after each phase:
- the share of `/dashboard` sessions that reach a second page
- the share of visitors reaching Circulars
- `metric_toggled` and `month_changed` events per session
- searches per opened circular

Exclude the bot traffic from China, Hong Kong and Singapore (Chinese browser language, single app page) using a PostHog test-account filter first, so the numbers can be compared fairly.
