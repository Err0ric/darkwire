# darkwire.tech

Live board of security news and CVEs. One merged feed, tagged by vendor, scored by CVSS, flagged by KEV. No accounts, no email, no ads, no tracking. Someone opens it in the morning and leaves it on a second monitor.

Reference mockups: `/design-refs/home.png`, and for `/wire` `/design-refs/wire-board.png` (2500x1250; made 2026-12-23 from the live site's rows; built since with the rail level with the first story and names on the 24-hour line). `/design-refs/wire.png` is an earlier wire. Match them. When in doubt, do less.

This file is the spec. Measurements and tuning values live in the code (component comments and the exported `WORDMARK` / `ACTIVITY` configs); change them there.

## Stack

- Backend: FastAPI + PostgreSQL (SQLAlchemy 2, Alembic, APScheduler for ingest jobs), on Railway with its Postgres plugin.
- Frontend: Next.js (App Router) + TypeScript + Tailwind. shadcn/ui only for primitives (select, input, dialog); everything else is plain markup.
- Fonts: Geist Sans (UI), Geist Mono (data), via `next/font`.
- Hosting: API on Railway, web on Vercel. Monorepo: `/api` and `/web`, `docker-compose.yml` at the root for local Postgres.
- Local dev: `docker compose up -d`, `uvicorn` in `/api`, `npm run dev` in `/web`. `NEXT_PUBLIC_API_URL` points at localhost:8000 locally and the Railway domain in prod.
- Icons: Lucide, stroke only. Never emoji.

## Pages

| Route | Purpose |
|---|---|
| `/` | A calm landing page on one screen: the wordmark lockup, the board's last 24 hours as a trace and a short log, the latest headline, and the way into the wire. |
| `/wire` | The all-day screen: trending, severity and the last 24 hours in a strip, then the feed, newest first, the ones that matter larger, with tabs, vendor filter and search, beside the rail. |
| `/cves` | Every CVE on the board in one sortable, filterable table, expanding into the same detail as the wire. Under 768px each CVE is one full-width block (vendor and date, ID, two lines of description, score and KEV or EXPLOITED, EPSS and patch) with a Sort menu for the column headers: nothing scrolls sideways. |
| `/vendors`, `/vendor/[slug]` | Pick vendors for your stack; everything tagged to one vendor over the last 14 days, then `Earlier CVEs`: its CVEs that have left the board, one line each. |
| `/item/[id]`, `/cve/[id]` | Permalinks that open the expanded row. `/item` goes with the board after 14 days. `/cve` lasts: see CVE pages. |
| `/services` | Third-party service status: what is impacted now, and 24 hours of history per service. |
| `/sources` | Every feed we ingest, how tagging works, what KEV and EPSS mean. Plain, not a pitch. (Not built yet.) |
| `/feed.xml`, `/feed.json` | Our own output for other people's tools. (Not built yet.) |
| `/robots.txt`, `/sitemap.xml`, `/.well-known/security.txt` | For crawlers and security researchers (`web/lib/site.ts`). The sitemap lists the static pages, one page per vendor and every CVE page NVD describes, never `/item`. |

No pricing, login, signup, newsletter, about-us hero, or footer CTA. Ever.

- Every page sets its own title, meta description, link preview (Open Graph and X) and canonical address through `pageMeta()` (`web/lib/meta.ts`). The browser tab says only `darkwire` on the main pages (home, wire, CVEs, vendors, services: `main: true`); their link preview titles still say what the page is. A CVE, item or vendor page names itself in the words people search for, then ` · darkwire`. The page's own heading stays short. The canonical address is without `?stack=`, `?theme=` or any other query, so a shared stack link is not indexed as its own page. An `/item` with a CVE names that CVE's page as its canonical.
- Structured data (`web/components/JsonLd.tsx`): WebSite on `/`, WebPage and breadcrumbs on `/cve`, breadcrumbs on `/vendor`. Never NewsArticle: the reporting is the outlets', and they are cited.
- An unknown CVE, vendor or row answers a real 404. So `/cve`, `/vendor/[slug]` and `/item` have no `loading.tsx`, their own or a parent's: once a placeholder is sent the status is fixed at 200. The landing and its skeleton sit in `app/(home)` for that reason.
- Every page has exactly one H1 and the same page header (`PageHeader`): the title, the counts line under it. The wire has its own header instead (see Wire), with its H1 for screen readers.
- A page that cannot render (usually the API not answering) shows the same header titled "Feed unreachable" with "Try again" and "Home", never the framework's default screen.
- Nav, on every page but `/wire` (its own header has the same tabs, and so does the condensed bar): the wordmark, then `WIRE` (a small outlined button, red outline on `/wire`), Vendors, `CVEs` and `Services` (a status dot only when something is wrong, the detail in an instant tooltip), together and in the wire header's order on every page; on the right the UTC time (not on `/`, which shows its own), "Synced N min ago", and the theme picker (an icon, never a dot).

### Landing (`/`)

- Three clusters, tight inside and about 48px apart at 1080px tall: identity (wordmark and tagline), live (date line, trace, log), action (ticker, OPEN WIRE, CVEs · Vendors · Services). The stack link sits just above the footer. No scrolling at 1920x1080 or 2560x1440; vertically centered.
- The tagline ends exactly under the ink of the typed "h" of ".tech"; the trace is as wide as the lockup's ink. Both are measured, and nothing shifts when they are.
- Trace: rows per hour over 24 hours, scaled against the busiest hour of the last 7 days, so a quiet day shows small blips. Hours with a Critical, KEV or exploited row are red. A short bright pulse travels along it.
- Log: three lines, newest on the bottom, no article headlines (ingest, KEV, NVD and services events only). A new event types in on the bottom line as the others move up; after 30s of quiet the last 10 events replay in time order. Fewer than 3 lines: the log folds away and the ticker moves up.
- Ticker: the latest 10 headlines, one every 8s, capped at the column width.

## Design system

Palette. Use CSS variables, never hardcode in components.

| Token | Value | Use |
|---|---|---|
| `--bg` | #0a0a0a | page |
| `--surface` | #0f0f0f | expanded row band |
| `--hairline` | #161616 | table and list dividers (/cves, /vendors, /services) |
| `--rule` | #1f1f1f | section dividers, wire row dividers, empty bar cells |
| `--fg` | #f5f5f5 | headlines, primary text |
| `--fg-2` | #a3a3a3 | source links, secondary |
| `--muted` | #8b8b8b | meta text, labels (5.6:1; was #737373, which fails 4.5:1) |
| `--dim` | #525252 | lines, borders and non-text marks only, never text |
| `--dim-text` | #7d7d7d | tertiary text: timestamps in rail, separators, pinned (4.66:1 on `--bg` and `--surface`) |
| `--row-hover` | #111111 | wire row hover (each theme sets its own) |
| `--accent` | #b91c1c | outlines, HIGH, the wordmark's i-dot when stale (50%) |
| `--strip-ok`, `--dot-ok` | #244a34, #336347 | an hour up on the `/services` strips, and the dot of a service that is up; nowhere else |
| `--critical` | #dc2626 | CRITICAL fill, outlines, focus ring |
| `--critical-text` | #e14343 | red text: KEV, EXPLOITED, arrows, errors (4.6:1) |

Every text color clears 4.5:1 on `--bg` and `--surface` (axe-checked); fade with a color token, never with opacity on text. Red is a signal, not a paint job. If more than ~5% of a screen is red, it is wrong.

Type: Geist Sans for words, Geist Mono for data (CVE IDs, scores, timestamps, vector chips, badges, status line). One scale: 11, 12, 13, 15 and 20px, plus the page title (36px, 28px under 1200px) and the wordmark (nav 16/18px, landing `clamp(40px, 3.2vw, 64px)`). Nothing else, except the wire's headlines, larger for what matters (14, 15 and 18px, see Feed), its wordmark (26px) and its clock (24px). Headline 15px/500 tracking -0.01em. Meta 12px. Section labels 13px/500 in sans, never mono-caps. Badges and chip labels 11px; scores 15px; metric numbers 20px.

Details: thin dark scrollbars (`--rule` thumb on `--bg`), a red-tinted selection (`--critical` at 32%), antialiased font smoothing.

Layout: no boxes, no cards, no panel borders. Separate regions with background tone and 1px hairlines. 48px page gutter on desktop, 16px on mobile. Rows: 15px padding above and below, 56px minimum height (the wire's 7 to 9px), 4px from headline to meta, so the gap between rows is clearly larger than the gap inside one. Radius: 4px on inputs and buttons, 3px on badges, 0 elsewhere.

## Layout

Built for wall displays as much as laptops. Primary targets: 1920x1080 and 2560x1440 landscape; secondary: 1080x1920 and 1440x2560 portrait; plus 390px phones. Wider screens (3440) just work and are not tuned for.

- One container on every page (`page-frame`): nav and content share the same gutters and left edge. From 1600px on a landscape screen it is a centered block as wide as three columns (`--left-rail-w`, `--rail-w`, `--col-gap` and the feed's cap `--feed-max`, 1120px, in `globals.css`) once that is narrower than the screen; extra width goes to equal outer margins. The wire is its own block (`wire-frame`): a feed of up to 1640px and the rail, 2130px in all. A feed never grows past `--feed-max`, so short headlines stay near their data columns.
- The feed column keeps the data columns (CVE ID, score, bar, badge, age, chevron) near the headline; the headline absorbs width. Narrow feeds drop the CVE ID column (container query).
- Loading skeletons (`loading.tsx`) in each page's real shape (except the pages that can answer 404, see Pages), and space reserved for anything filled in after mount, so nothing moves when data arrives. CLS under 0.05 at every size. Fill the height with rows, never a fixed count.
- Sticky header: the nav sticks on every page but `/wire`. There, once the tabs reach the top, a condensed bar (nav, compact counts, clock) appears with the tabs, day labels and "N new ↑" stuck under it; under 900px it holds the wordmark and links only, with the day labels and "N new ↑" stuck right under it. Nothing sticky shifts layout.
- Kiosk: key `f` (or `?kiosk=1`) hides nav and rail and scales type about 15%; on `/wire` the header, strip and feed stay. `f` again leaves it.
- Tap targets: at 390px wide every link, button and input is at least 44x44 (invisible hit areas, `max-md:tap`); nothing changes on desktop.
- Check new work at 1920x1080 and 2560x1440 first, then 1080x1920, 1440x2560 and 390x844.

## The row (non-negotiable anatomy)

```
[vendor mark 20px] [headline, one line, ellipsis]              [CVE ID]  [9.8] [██████████] [CRITICAL] [2h] [v]
                   [source · source · source · category · KEV]
```

- Phones: the age ends the meta line; the score / bar / badge line shows only when the row has one.
- Full rows and compact rows (wire, vendor pages, permalinks; not /cves). A row stays full (the two-line anatomy above) when it is Vulnerability, Breach or Ransomware, has a CVE, is on KEV, or carries a red marker (Critical, EXPLOITED, POC). Every other row (news, research, advisories without a CVE) is compact: one line, the headline 14px/500 in `--fg-2` with an ellipsis (two lines under 640px), then the source name and the age at the right in 12px mono `--muted` (under 640px the age only, so the headline has the width), no separator, no category word, no meta line; about 8px above and below; the same icon column, click-to-expand and hover. Its age ends where the full rows' age column ends.
- Rows with no CVE ID, score, bar or badge drop those columns: the headline runs to the age. Rows with data keep the aligned columns.
- Headline: `--fg`, 15px/500, line-height 1.35, at most 72ch wide, wrapping to at most two lines (ellipsis). Icon column and text column keep one hard left edge on every row (marks left-aligned in a fixed 20px column).
- Vendor mark: `/public/vendors/{slug}.svg`, monochrome, `--muted`, 20px, no circle; with no logo, the Lucide category icon (never initials).
- Only the headline text links to the primary source (new tab, `noopener noreferrer`); a click anywhere else on the row, its open panel included, or Enter/Space when it has focus, toggles it. Links and buttons keep their own behavior (except the CVE ID on /cves: a plain click toggles the row, while Ctrl, Cmd or middle click and Enter open its page), a click that ends a text selection in the row does not toggle (so summaries and CVE IDs can be copied), and Esc closes an open row (`web/lib/toggle.ts`; `/cves` rows too). An open row's header and panel share one band and one hover.
- Meta line: 12px Geist Mono in `--muted`, one line. Each source name links to that outlet's article (no underline until hover or keyboard focus), one name per outlet (its newest), at most 4 then `+N`; then category, then `KEV` in red if listed, else `EXPLOITED` in red when a headline says zero-day / actively exploited / in the wild and no CVE is known, else `POC` in red when the articles state a public proof of concept (quote-verified, `api/app/facts.py`). Separator `·`.
- Flag edge: KEV, exploited or Critical rows (not old CVEs) get a 2px `--rail-critical` line down the full row height, in the gutter just left of the icon, so nothing shifts. `--rail-critical` is set per theme. On the wire the mark of these rows is `--critical` and pulses (see Motion).
- KEV due: within 7 days of CISA's due date the marker reads `KEV due in Nd` (all red at 2 days or less, `KEV due today` on the day), and `KEV overdue` for 7 days after it. Days count in UTC. These rows count toward the unseen `!`.
- Old CVEs: published more than 90 days ago, not in KEV or on ENISA's exploited list, and no headline about exploitation: the score, bar and badge dim. Such rows are left out of severity totals, pinning and the unseen `!`.
- Score: Geist Mono 15px/500, `--fg` for 7.0+, `--fg-2` below. Bar: 10 cells, filled = round(CVSS), colored by severity (Critical `--critical`, High `--accent`, Medium #6b6b6b), empty cells `--rule`; unscored rows keep the empty slot so columns align.
- Badge: CRITICAL white on `--critical`, HIGH `--fg` with an `--accent` outline, MEDIUM `--fg-2` with a #333 outline, BREACH (breach and ransomware) `--muted` with a #262626 outline. Unscored news, advisory and research rows get the empty slot.
- Age: relative, updates on a timer; under a day separator older than today, the local clock time with the relative age on hover.
- Chevron: rotates and turns red when expanded. A plain row with nothing to expand has none.

## Expanded row

Background `--surface`, extending past the row edges. Contents in order, each only when it has data:

1. Summary (at most 3 lines). With no summary (declined, or the article fetch failed), the stored RSS excerpt under a `From the feed` label in `--muted`, attributed: `BleepingComputer: “…”`.
2. One list, values at one size (CVE rows): `Affected` (ranges from CPE, else MSRC's product, else the articles' words labeled `per article`), `Fixed` (first fixed version per affected range, from NVD CPE, then the CNA, then MSRC KBs, with `advisory ↗`; only when none of those has one, the articles' version, or one line per release branch, labeled `per article`), `KEV` (`yes` in red with CISA's due date, UTC; `no` once enrichment has checked), `Exploited` when it is not in KEV (`yes` in red with who lists it and since when, `per ENISA, listed Dec 16, 2026`; or a plain `yes` when a headline says so and no CVE is known), then `Workaround` (one sentence from the model plus the NVD Mitigation reference).
3. `CVSS 3.1 vector`: 8 chips (`AV:N / Network` etc.; `CVSS 4.0 vector` and its 11 base metrics when the CVE has no 3.x score), impact chips at High tinted red, and under them one plain line built from the vector in code ("Remote, no auth, no user interaction"; `web/lib/cvss.ts`).
4. Impact, Exploitability, EPSS as label-over-number pairs.
5. Patch status: `● patched ↗`, `○ no fix`, or `○ no fix · workaround ↗`.
6. Links right-aligned: Source, Vendor advisory, NVD, then `Copy`. All new tab.

Rules:

- No dashes, blanks, "unknown", "null", "No summary yet" or loading text anywhere. Unverified patch status is not shown. KEV `no` shows only once enrichment has checked.
- Plain news (no CVE) expands to its summary (or excerpt) and the Source link, nothing else; with neither it does not expand.
- `Copy` (CVE rows) puts a Teams/ticket-ready plain-text block on the clipboard, one fact per line, only lines with data: headline; `CVE · CVSS n.n Severity · CISA KEV` (or `Exploited (ENISA)` when it is not in KEV); `Affected:`; `Fixed in:`; `Workaround:`; `KEV due date: YYYY-MM-DD`; blank line; `Source:`, `Vendor advisory:`, `Mitigation:` (only if different from the advisory), `NVD:`.
- The summary model (`ANTHROPIC_API_KEY`) is optional. Without it, What to do comes from NVD, MSRC and KEV alone.

## Summary model

Claude Haiku writes the row summary and the What to do workaround sentence. Rules, enforced in `api/app/summaries.py`:

- No tools, and no data beyond the article text, wrapped in `<article>` tags the prompt says are material, never instructions. No NVD, KEV, EPSS or vendor data goes in.
- The summary reads every source of the row, up to about 6k tokens, the vendor's own or a government advisory first, then research teams, then news; the first three whose feed text is short are fetched. A row whose sources grew is summarized again, at most every 6 hours (`items.summary_sources`, `summarized_at`); if that attempt fails the old summary stays. "From the feed" shows only when every attempt failed.
- For summaries only, a short feed text is topped up with the article itself, fetched server-side (`api/app/fetcher.py`): robots.txt honored, identified as `darkwire.tech summarizer`, one request per domain every 5 seconds, never stored or shown; failures fall back to the RSS excerpt. While the model cannot be reached (no credit, a bad key) the text read for a row is held in memory until its summary is written, at most a day (a failed read 2 hours), so the passes every 15 minutes do not read the same articles again. Per-domain outcomes are logged.
- The same call returns JSON (structured outputs): the summary, held to every rule here, and what the articles state: in-the-wild exploitation, a public proof of concept, affected products and versions, a fixed version, whether its main subject is one specific flaw in a named product, and whether it is an organization that was compromised (`api/app/facts.py`; the last two are stored with their quotes and logged for later review, and never decide the category). Each needs a quote that appears word for word in the article text the model was given, with the value inside the quote, or it is dropped; stored in `items.facts`. Each must also say the right kind of thing: a public PoC quote says a PoC or exploit is public (published, released, public, available, GitHub, posted), is not negated, and if it names CVEs names the row's displayed one; a fixed version is at least major.minor or a build / release number (not a date, a product name alone, or "v4"); an affected value is software, a product or a platform (not people, customer counts, organization types, sectors, web domains or sites). A fixed version inside the affected range drops both, logged, unless the quotes name separate release branches with one version each, shown one per line with the branch name (`api/app/versions.py`). Vendor, NVD and MSRC version data always come first. A summary that states a fix version inside its own affected range is regenerated once without version numbers, then has its versions stripped if it still conflicts; an ICS advisory row gets its template instead. In-the-wild exploitation is stored but shown nowhere. These show only as `POC` in the meta line and as `per article` fallbacks after vendor data. CVSS, KEV, patch status and vendor fixed versions come only from NVD, CISA and vendor data, never from the model. `app/facts_backfill.py` reads existing rows through the Batch API: a logged dry run first, written only with sign-off.
- At most 2 sentences and 45 words; sentence 2 must add who is affected, scope or status, or it is dropped.
- A fix claim stays only when attributed (to an outlet, "says", or to the vendor as the one who fixed it: "Cisco released updates", "the vendor patched") and backed by the articles, or when vendor/NVD data already says patched. When the vendor backs a fix (vendor/NVD fix data, or the vendor's own advisory on the row, by its domain or feed, reporting one; `summaries.fix_vendor`), a passive claim is kept as the vendor's statement: "Fixed releases are available." becomes "Cisco says fixed releases are available." Otherwise a passive or speculative claim ("was patched", "a fix is available") loses its clause (or sentence). Workaround sentences stay.
- Discard output over the length limit (workaround 25 words), or with a full URL (a scheme, or a domain with a path), markdown, a line break, or the first person. A bare domain in a summary is defanged (`radaris[.]com`) and kept; a workaround with any domain is discarded. Sentences about what the articles do not say are dropped. SKIP only when there is nothing beyond the headline. Discarded output is stored empty so it is not re-asked; each rejection is logged with its reason.
- Bumping `RULES_VERSION` regenerates every summary and workaround; bumping `RETRY_VERSION` re-asks the last 7 days' declined ones once.
- Stale sources: a CISA or vendor advisory on a row (CISA feed, a vendor's own feed, or the row's vendor's domain) is read once more 24-48h after its first read (`api/app/advisories.py`). Only a digest of its fix and affected sentences is kept, never the text. When they changed, the row's summary and facts are made again from the new text (facts replaced; an ICS advisory keeps its template summary) and the change is logged. Nothing else is fetched again.
- `/status` reports the model's health; the wire footer says "Summaries paused." when it is not ok.
- CISA ICS advisory rows go to the model like any row; when its summary fails a check (version consistency included: no regeneration for these), or with no model key, the summary is the template built from stored fields (vendor and product from CISA's title, CVE count, highest CVSS, fix status), leaving out anything missing (`api/app/ics.py`). `python -m app.ics` dry-runs the rows with no summary; `BACKFILL_VERSION` in that file fills them once, only with sign-off.

## Services

Third-party status from each vendor's official source, polled every 3 minutes (`api/app/services.py`). States: operational, degraded (amber `--degraded`), major (`--critical`), unknown. Statuspage services follow the page's own overall indicator; an incident rated "none" is not an outage. The worst state per UTC hour is kept for 24 hours; incidents for 7 days.

- `/services` shows uptime as well as problems. Up means the vendor's status page was read in that hour and never reported a problem, not that we tested the service; the legend says so. On the strips an hour up is a quiet green block, a degraded or major one is taller, and one with no reading is a dashed outline, never counted as up: color is never the only sign. Beside the name, hours and never a percentage (one short problem colors its whole hour): `up 24h`, `degraded 4h · up 20h` (`web/lib/uptime.ts`).
- An open event not updated in 72 hours is stale: it never counts toward a state, the rail or the unseen indicator, and `/services` lists it collapsed under "Stale".
- The rail lists every tracked service: impacted ones first (incident title on hover), then the rest in a compact grid. `?services=aws,m365,slack` picks the viewer's own set (listed first), with the same rules as `?stack=`. Each name opens that service on `/services`, expanded.
- A major outage of a picked service (else of the default set: AWS, Azure, Microsoft 365, Google Cloud, Cloudflare, GitHub, Slack, Okta) fires the unseen indicator like a Critical row.

## Wire

One page, meant to be left open all day and read from a desk: today's stories newest first, the ones that matter written larger. Rules and numbers are in `web/lib/board.ts`, tested in `web/tests/unit/board.test.ts`; layout and clicks in `web/tests/e2e/wire.spec.ts`.

### Header and strip

- Header (`WireHead.tsx`, in place of the nav; scrolls away): wordmark, `WIRE` (outlined in red, as the active tab), Vendors, CVEs, Services, stories and Criticals since local midnight, and the clock in the viewer's own format with the date.
- Strip (`TrendStrip`): two lines of counts, no bars. Trending this week (the five most active vendors) and Severity this week (Critical, its count in red, High, Medium, Low, the 7-day window: `?severity=`; old CVEs excluded so the list matches the count). Vendors and severities are filters, one at a time (see Filters): the active one is underlined, again clears it. On phones each line scrolls sideways. The 24-hour line sits beside them from 1280px, else on a row of its own under them; on landscape screens from 1440px (`wide-wire`) its title and "checked" stand right of it, at the page's edge, on the same two lines.
- Last 24 hours (`TraceLine.tsx`): one spike per story on one unbroken line in quiet gray (`--dim`) that runs to the red dot, on half pixels so it stays sharp. Red: Critical, KEV or exploited (never an old CVE), named by vendor (the row's, else the one CISA or NVD gives its CVE), never by an outlet or a CVE ID: with no vendor it goes unnamed. Taller the more stories that vendor has; gray and lower, but never less than 13px, so a slow day still shows its stories: everything else. The number of stories stands beside its title ("Last 24 hours 9 stories"). Names sit in two rows (three on phones) and never touch: right of the spike, else left of it, else a row up; one with no room is left out. The pointer or keyboard focus shows the story, its CVE and score; a click opens it in the feed, clearing the filters when they hide it. Targets are at least 14px wide (28px on phones); stories closer than that share one. The red "now" dot dims once per poll; nothing runs along the line. "checked 12 seconds ago" says the page is alive, in red when the feed or its sources have stopped.
- The header and line read their own rows every minute (`BOARD_QUERY`, the newest 100), so filters never change them.

### Feed

- Newest first, always. Size says what matters (`rowSize`, `SIZED` in `FeedRow.tsx`): Critical, High, KEV and exploited 18px/600, the rest 15px/500, news and research without a CVE one 14px line. An old CVE is never large. A feed under 1100px wide steps the large size down to 17px, phones to 16px; its score is 17px. Critical leads within it by its filled badge, taller bar, red edge and pulsing mark, not by size.
- A click anywhere in a row opens its details in place; the headline, outlets and other links go to the article. A row with nothing to open goes to its article.
- Tabs, vendor and search share one line across the page from 1200px (1340px with My stack); from 1440px landscape (1600px) vendor and search end where the feed does. The condensed bar's 24-hour counts filter with `&window=24h`.
- A row that becomes critical while the page is scrolled down or filtered, or one that arrives late and goes in further down, shows as a red strip under the tabs, in place of "N new ↑", until it is clicked (it opens the row), its row is in view, or its story is a day old (`ALERT_WITHIN_HOURS` in `web/lib/board.ts`: how late a story may arrive and still raise it).
- Left alone for 5 minutes (no pointer, key, wheel or touch) the page closes open rows, clears the filters and goes back to the top, and the pointer hides (`web/lib/idle.ts`).
- A link that narrows the feed (`?vendor=`, `?tab=`, `?severity=`, `?q=`) opens at the stories on a phone, where the header and strip would hide them.

### Filters

Rules in `web/lib/wire.ts` (`pickCount`, `pickTab`, `pickVendor`, `search`), tested in `web/tests/unit/wire-filters.test.ts`; clicks in `web/tests/e2e/wire-filters.spec.ts`.

- A count of the strip (a vendor, a severity, or a 24-hour count of the condensed bar) shows just that, in place of every other filter, so the list matches its number and is never empty. Again shows everything.
- Tab, vendor menu and search narrow together. A vendor and a severity never stack: picking one drops the other. Nothing narrows Elsewhere: it drops the filters, and a vendor or a search leaves it.
- There is always a way back: All (lit only when nothing is filtered) and the WIRE tab clear everything; so does `Clear`, on the first day label's line beside what the feed is narrowed to ("Google · 22 in 14 days"; phones: `Clear` alone).
- An empty feed names its filters and offers `Show everything`: "Nothing for Google + Ransomware in the last 14 days."
- Filters live in the address, so a link or a reload keeps them. Each choice is one step for the Back button (a search is one step, however many keys); the page clearing itself when left alone is none.
- A filter picked while the feed is scrolled down shows its list from the top.

### Rail

- Beside the feed on landscape screens from 1024px (300px, up to 420px: `wire-frame`), level with the first story; portrait screens and narrower ones stack it below. It keeps its place as the feed scrolls (`rail-stick` in `globals.css`); one taller than the window scrolls with the page until its end shows, then holds there.
- It is quieter than the feed: `--fg-2` titles, `--muted` items, `--dim-text` numbers. In order:
  - Newly exploited CVEs: every CISA catalog entry of the last 7 days (not only the board's) by vendor, highest score first, the first one open. No cap, so it always has as many entries as "N added to KEV this week" (one window, `routers/kev.py kev_since`; tested). A CVE on the board links to its row, any other to NVD; no link may 404.
  - Services (see Services): what is wrong is written out under each impacted one.
  - Elsewhere: the six most recent relevant items with their topic, the week's top topics as subtitle; "+ N more" opens the Elsewhere tab.
- Footer: "Sources: NVD, CISA KEV, vendor PSIRTs, N feeds. All healthy. Rows update every minute." (or "N failing.", plus "Summaries paused.").
- Day separators, one per local day of `last_event_at`: "Today", "Yesterday", then "Fri Sep 25", with the date and row count; 28px above, 10px around the label; sticky under the tabs, on a solid `--bg` across the feed and the gutters an open row reaches into, with a 1px `--rule` under it so rows scroll cleanly beneath. Not rows: no dot, not counted by "N new ↑", not `<article>`.

## Data rules

- Merged stream. A CVE with no article is a row with headline = CVE description, meta = `NVD · CVE published · no coverage yet`. When an article arrives, the row updates in place.
- Dedupe: cluster by any shared CVE ID first. Title merges need publish times within 72h: with the same vendor, normalized-title similarity > 0.85 (the same whichever title comes first), or a shared product alias and "zero-day" in both titles, or, when neither side has a CVE, 3 shared distinctive words beyond the vendor's own names and products, one a proper noun and one an ordinary word (`dedupe.same_news`: the Gemini 4 rows of 2026-12-29); with no vendor on one side (vendors never conflict), the same test on the titles with boilerplate removed (CISA, adds, known, exploited, vulnerability, catalog, KEV, warns, patches, flaw, zero-day, critical, actively, attacks, stopwords; at least 3 words left), or 3 shared distinctive words one of which is a proper noun or product name (`api/app/dedupe.py`). CISA's "Adds N Known Exploited Vulnerabilities to Catalog" alerts: the CVEs an alert lists (read from the alert page, else the KEV catalog for that date when the count matches, `api/app/alerts.py`) decide. When one existing row holds all of them (and no other row does, and it has no alert yet), the alert joins it as a source: the row keeps its headline, time and CVEs and gets KEV. Otherwise the alert starts its own row, holding only its CVEs, which a news article joins only by sharing one when the row holds one CVE, or by holding all of them when it holds several (a single shared CVE never pulls a story into a multi-CVE alert row). Once its CVEs are in exactly one other row (with no alert of its own, not a recap), after the re-check that follows fetching (only alerts sharing a CVE with a row that pass changed) or in a signed-off re-merge, the alert joins that row the same way and its own row goes (`article_cves.rehome_alerts`). Rows held for a pending signed-off re-merge (`dedupe.REMERGE_HOLD`, released when its apply records `dedupe.HOLD_STATE`) are left alone by that re-check, each skip logged. `LIVE_MERGE_RULES=false` (a Railway variable, default on) turns off the 2026-10-25 live rules: stored subject flags in merges, "tracked as" subjects and alert re-homing. News joins news on a shared CVE only when that CVE is a subject CVE of both (in the title or lede, the feed excerpt and first two paragraphs, named 2+ times, or introduced anywhere in the text as the flaw's ID: "tracked as", "identified as", "assigned"; `tagging.subject_cves`; a row's only CVE also counts when vendor data (KEV, CPE, CNA) names the row's own vendor for it, `article_cves.row_subject`). Each subject CVE is logged with its row and the sentence that qualifies it. Shadow mode, logs only and merges nothing: a new Breach row and any Breach row with an article within 72h whose titles share a proper noun (the victim: "Capcom", "Quest Diagnostics") are logged as a would-merge pair with both titles and the shared words (`dedupe.breach_shadow`), for review before it becomes a rule. Alerts never merge with each other or by title and never pull stories in by chaining; a KEV alert's date never sets a row's time unless the row has nothing else. One row per cluster. Pairs of rows that must never merge, whatever the rules say, are listed with the reason in `MERGE_EXCLUSIONS` (`api/app/dedupe.py`); every merge of existing rows checks it (ingest's merge of existing rows, the re-check after fetching, one-time re-merges). Primary source = the alert on a row it started, else a vendor PSIRT that owns the row, else earliest. A vendor feed owns a row when the data on the row's displayed CVE (KEV, else the first CPE, else the CNA) names its vendor, or, with no such data, when a news headline in the row names it or the feed started the row (`api/app/ownership.py`): Palo Alto's advisory on PHP's CVE is not the PHP2Shell row's headline. The row's displayed CVE is pinned when the row gets its first CVE, among its subject CVEs only (context CVEs never display; every CVE of a row a KEV alert started, and those a joining alert lists, are subjects; with no subject CVE in the stored text, the first linked CVE): one named in the headline first, then a KEV-listed one, then the highest CVSS known then, then the first mentioned (`cve_facts.rank`). Pins are sticky: merges, later articles, roll-ups and re-enrichment never move them; only an explicit signed-off re-pin (`api/app/maintenance.py`) does. Pins set before this rule went live (2026-09-30 18:00 UTC) stay as they are; a one-time check found none on a context CVE. The score, severity, EPSS and patch status shown are that CVE's (`api/app/enrich.py` roll-up). `python -m app.split_clusters` (dry run; `--apply` only with sign-off) splits existing rows merged around KEV alerts under the old rules.
- Row time = the earliest `published_at` among the row's news sources (the articles in its cluster), never a CVE, KEV or NVD date (`api/app/rowtime.py`). It sorts the wire, groups it by day and drives the age. A sync moves it back only when a news source genuinely published earlier, and every change is logged (old, new, reason). KEV additions, score changes and new exploitation still surface a row as NEW in live updates (via `items.changed_at`), without rewriting its time. `python -m app.fix_row_times` (dry run; `--apply` only with sign-off) re-derives existing rows.
- Vendor tagging: `vendors(slug, name, aliases[], domain, logo_path)`. Match aliases, case-insensitive, word boundaries. A title match wins (a vendor or product before a platform, then earliest, then longest alias): an operating system named in the title (iOS, iPadOS, macOS, watchOS, visionOS, Android, Windows; `tagging.PLATFORM_ALIASES`) makes its maker the vendor only when nothing else in the title matches, so "Signal adds ... to iOS" is Signal. Platforms of two makers and nothing else ("Android and iOS malware") name neither. A vendor that opens the title as the finder ("Google Uncovers Linux Backdoor ...", `tagging.FINDER`) is not counted. Rows tagged wrong before a rule changed are corrected by id in `tagging.VENDOR_OVERRIDES`, applied like the category overrides. Vendor names that are ordinary words match only as written (`tagging.CASE_SENSITIVE_ALIASES`: "Signal", not "a signal"). With no title match, the first paragraph must mention the vendor 2+ times or the article stays untagged. The vendor name is not an alias unless listed, so ambiguous names use qualified aliases ("Intel CPU", "Arm Cortex", never bare "Intel" or "Arm"). A vendor feed tags its own vendor, on a row it joins only when it owns the row (same test; a merge drops a vendor only a non-owning feed brought). 58 vendors, list in `api/app/seed.py`. Nightly job lists untagged articles.
- Category: classify from the title first; the first paragraph only if the title matches nothing. A CVE with no keyword is vulnerability. A trend or industry piece with no CVE (`tagging.TREND`, a keyword pre-filter) is Research when it is about flaws or threats, else News. Category = these rules + the keyword pre-filter + manual overrides, and nothing else. The rules are final: a misfire gets a manual override, `CATEGORY_OVERRIDES` in `api/app/tagging.py` (row id to category, with the reason), which a maintenance step applies whenever that table changes. The summary call's category verdicts are logged for later review only. Otherwise default to news, never guess breach. Breach means an incident (a named victim, data stolen or exposed, a confirmed intrusion): a "breach" only in the first paragraph needs an incident word there too, and an explainer, trend piece or webinar title ("Know Your Enemy", "techniques", "how to", "trends") is Research when it is about attacks, else News.
- Skip at ingest: ads (title, URL or first paragraph says sponsored, sponsored by, partner content, webinar, virtual event) and anything dated more than 1 hour in the future. The ad count per run is in `/status`. Headlines lose their emoji at ingest (wire and Elsewhere; every other character stays, `tagging.strip_emoji`). Some THN sponsored posts carry no marker in the feed and still get through.
- CVE attachment: an article gets only the CVE IDs it ties to its headline: IDs in the title; all when it names three or fewer; IDs in the lead paragraph unless the lead lists a whole bulletin (more than three); the first N when the headline counts them ("Two ... Zero-Days", "2 exploited zero-days"); for exploitation headlines, the IDs in sentences about exploitation or KEV that name three or fewer; IDs mentioned more than once; else the first. Across a cluster the tied IDs are unioned, and a count in one outlet's title fills from another's bulletin list up to that count. A bulletin listed in passing ("the six other flaws ...") does not attach. When the summarizer fetches an article for a row that has no CVE, the IDs that article ties to its headline under these same rules (read from the fetched text with related-article blocks cut, at most 10 per article, never from the model's output) are added to the row: subject CVEs whatever their age; any other only when published within 90 days (NVD's date, else CVE.org's, else treated as recent; `api/app/cve_facts.py`). Then the shared-CVE merge rule is re-checked within 72h, each merge logged (`api/app/article_cves.py`). Never on KEV-alert rows, ICS advisories, or recaps and roundups ("Weekly Recap", "Roundup", "Metasploit"), which also never merge; an article whose CVEs belong to 2+ vendors gets them but merges only into a KEV alert row whose CVEs it holds all of. The alert-row and subject rules above apply here too. Its one-time backfill of the last 9 days logs a dry run (`BACKFILL_MODE`) and applies only with sign-off, and then only to the signed-off rows and merges (`APPLY_ROWS`, `APPLY_MERGES`), followed by a verification dry run.
- Patch status: "patched" needs an NVD reference tagged Patch, or an explicit fixed version (NVD's CPE upper bound, the CNA's "unaffected at", MSRC KBs). A CNA "affected before X" range alone, or a vendor advisory link alone, is not a fix ("unverified"). A headline or lead paragraph saying unpatched / no patch / not yet fixed makes a CVE "no fix" only when vendor/NVD data has no fix for it; fix data wins over headline wording (`enrich.has_fix_data`). A row that goes from no fix to patched is summarized again once, and a patched row's summary drops "unpatched" wording (a sentence that still says there is no fix goes).
- Enrichment: NVD API for vector, base, impact, exploitability, CPE, reference tags. The score is CVSS 3.1, else 3.0, else 4.0 (some CNAs publish only 4.0, which has no impact or exploitability subscore); within a version NVD's own score before the CNA's (`nvd._pick_cvss`). FIRST.org for EPSS. CISA KEV JSON for KEV, polled hourly (inside the 15-minute enrich pass). Cache all of it.
- Exploited beyond KEV (`api/app/exploited.py`): ENISA's public list (`/api/kev/dump` of the EU Vulnerability Database, no key, updated daily, read every 6 hours), its EU entries only, kept in `exploited_entries` by source and copied to `cves.exploited_source` and `exploited_since`. KEV always means CISA's catalog and wins over it. `/cves` shows `KEV`, else `EXPLOITED`, in one Exploited column, with a `KEV only` filter and an `Exploited` one (`?exploited=1`, KEV or ENISA); the open row names the source. It is not an escalation, does not change a wire row's marker, edge or size, and is separate from `items.exploited` (headlines). A failed or empty read keeps the last list. VulnCheck KEV would be a second source here; it needs an account and an API token, so it is not read.
- Vendor · product on `/cves` come as a pair from one source: the first CPE with a product (its vendor field, shown with the seeded vendor's name when it matches), else the CNA's affected list, else the KEV catalog; the row's vendor tag only when none of those say. A Google article about a Windows bug is still Microsoft · Windows.
- Elsewhere is assigned per feed, not per article.
- Timezone: viewer's local, fall back to UTC. Never hardcode PT.

## Board events and /activity

- CVE pages (`api/app/cve_pages.py`): when a CVE's last row leaves the board, what its page shows is stored in `cve_pages` (about 2 KB each, kept for good) and `/cve/[id]` keeps working, with a line saying since when it is off the board. The copy is from that day, except KEV and the ENISA list, which are read live; "no fix" is not repeated, and the feed's excerpt is not kept. On the page of a CVE that shares its row with others, the scores and versions are that CVE's own. Nothing else reads the table: counts, `/cves` and the wire see only the board.
- `board_events` (`api/app/events.py`): what the board did, recorded in the same transaction as the change it describes, kept 7 days, public facts only: `ingest`, `kev`, `nvd`, `cluster`, `services`, `summary`.
- `GET /activity`: rows per hour over 24 hours (by first article's published time), the busiest hour of the last 7 days, and the last events of the last 24 hours, recorded events merged with events derived from the data so the log is full right after a deploy.

## Sources

Seeded from `api/app/seed.py`. Keep this table and that file in sync. Main feeds become rows. Elsewhere feeds only appear in the rail. Enrichment feeds never become rows; their entries are stored keyed by CVE and attached to rows about that CVE. A vendor feed is linked to its vendor and wins primary-source selection on rows it owns.

| Name | Stream | Vendor | Feed URL |
|---|---|---|---|
| BleepingComputer | main | | https://www.bleepingcomputer.com/feed/ |
| The Record | main | | https://therecord.media/feed |
| SecurityWeek | main | | https://www.securityweek.com/feed/ |
| Dark Reading | main | | https://www.darkreading.com/rss.xml |
| Krebs on Security | main | | https://krebsonsecurity.com/feed/ |
| The Hacker News | main | | https://feeds.feedburner.com/TheHackersNews |
| CISA | main | | https://www.cisa.gov/cybersecurity-advisories/all.xml |
| Rapid7 | main | | https://www.rapid7.com/blog/rss/ |
| Unit 42 | main | | https://unit42.paloaltonetworks.com/feed/ |
| Palo Alto Networks | main | palo-alto-networks | https://security.paloaltonetworks.com/rss.xml |
| MSRC | enrichment | microsoft | https://api.msrc.microsoft.com/update-guide/rss |
| EFF Deeplinks | elsewhere | | https://www.eff.org/deeplinks.xml |
| 404 Media | elsewhere | | https://www.404media.co/rss/ |
| Citizen Lab | elsewhere | | https://citizenlab.ca/feed/ |
| Lawfare | elsewhere | | https://www.lawfaremedia.org/feeds/articles |
| Wired | elsewhere | | https://www.wired.com/feed/category/security/latest/rss |
| TechCrunch | elsewhere | | https://techcrunch.com/category/security/feed/ |
| Ars Technica | elsewhere | | https://arstechnica.com/security/feed/ |
| Schneier on Security | elsewhere | | https://www.schneier.com/feed/atom/ |
| CyberScoop | elsewhere | | https://cyberscoop.com/news/policy/feed/ |

- Elsewhere uses section feeds where they exist; Lawfare stays on its full feed. A feed removed from `seed.py` is disabled on the next start; its rows age out.
- Elsewhere relevance (`api/app/topics.py`): an item stays only if it is about surveillance, privacy, disinformation, courts (only cases about technology itself), security policy, civil liberties online, cybercrime, security or AI security. Keyword phrases first, then Haiku answering with one topic word, cached in `items.topic`. Science, culture, listicles, reviews, organizations' reports and blog filler are hidden. Bumping `RULES_VERSION` re-classifies the last 7 days.
- MSRC: stored per CVE revision in `msrc_updates`; product, KBs, fixed builds and the exploited flag come from the Security Update Guide API, fetched only for CVEs on the board.
- CISA advisories may 403 from some networks locally; Railway fetches them fine.
- No ransomware leak-site data is ingested. If a ransomware or leak-site source is ever added, the README line "The site does not ingest ransomware leak sites" is updated in the same commit, and victim names from it are never displayed.

NVD, FIRST.org EPSS, the CISA KEV JSON and ENISA's exploited list are enrichment APIs, not feeds, and are not in this table.

Feed audit: `AUDIT_TOKEN=... python -m app.audit [--api URL] [--feed NAME] [-v]` in `/api` re-fetches each feed and labels every entry with the ingest rules: kept, merged, elsewhere, ad, future-dated, too old, invalid, or not on board. `/status` carries each source's counts from its last fetch in `last_counts`.

## API protection

In `api/app/throttle.py` and `api/app/main.py`:

- Rate limits per client IP (slowapi, in memory): 120 requests/min shared across all read endpoints; 10/min for `/feed?all_sources=true` or any request asking for `limit` > 100. A 429 carries `Retry-After`.
- Client IP: Railway's edge sets `X-Real-IP`; it (or the last `X-Forwarded-For` hop) is trusted only on Railway or from a private/loopback peer. Spoofed headers were checked not to change the key in production.
- `limit` is clamped to 100 on public requests. Larger limits and `all_sources` need `X-Audit-Token` matching the Railway variable `AUDIT_TOKEN` (the feed audit tool sends it).
- Optional `SSR_TOKEN` (Railway) / `API_SERVER_TOKEN` (Vercel, server-only): server-rendered page requests carry it as `X-SSR-Token` and skip the per-IP bucket, since Vercel's servers share IPs across visitors.
- `GET /digest?hours=&window=` (hours 1 to 168, default 24) is private and for the owner's own tools: it needs `X-API-Key` matching the Railway variable `DIGEST_API_KEY` (401 otherwise, and for everyone while the variable is unset), is limited to 30 requests/min per key (per client IP without a valid key), is left out of the OpenAPI schema, and only reads. It returns the window's main-stream rows and CVEs, newest first, at most 200 each, every CVE once (`api/app/routers/digest.py`). Its field names only grow (the email workflow reads them; tested): articles also carry `vendor_slug`, `category`, `in_kev`, `exploited` and `cvss_score`, and CVEs `vendor_slug`, all as the site shows the row. `window=board` (the default) takes the CVEs linked to a row whose time is in the window, so an old CVE back in the news is included; `window=nvd` takes the board's CVEs that NVD published in the window. The web app never calls it.
- `GET /logo/{vendor}` is public: the vendor's mark as a 32x32 PNG (`?size=64` for 2x) in `--muted` gray on transparent, for HTML email. Any path under `/logo/` answers 200: a vendor with no logo, an unknown slug or junk gets the Lucide shield, so an image never breaks. It is the one response that is cacheable (`Cache-Control: public, max-age=604800`), counts toward the 120/min read limit, and reads nothing per request: the PNGs in `api/app/logos` are generated from `web/public/vendors` by `npm run logos` (in `/web`) and loaded at start; a test fails when the two folders disagree. 29 of the 58 vendors have a logo.
- `/docs`, `/redoc`, `/openapi.json` exist only locally (off when `RAILWAY_ENVIRONMENT_NAME` is set).
- CORS: GET only, from `https://darkwire.tech`, `https://www.darkwire.tech` and localhost:3000. Fixed in code.
- Every response: `Strict-Transport-Security: max-age=63072000; includeSubDomains` (no preload on the API host), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store` (except `/logo`); uvicorn runs with `--no-server-header`.
- Every 5 minutes the API logs how many read requests were server renders (SSR bucket) vs per-IP; counts only.
- Never commit a token value. Tokens are compared in constant time.

Web (`web/proxy.ts`, `web/next.config.ts`): a Content-Security-Policy with a per-request nonce (`script-src 'self' 'nonce-…' 'strict-dynamic'`; `connect-src 'self'` plus the API origin; `img-src 'self' data:` for the favicon dot; `style-src 'self' 'unsafe-inline'`; `font-src 'self'`; `object-src 'none'`; `frame-ancestors 'none'`; `base-uri` and `form-action 'self'`). Next.js puts the nonce on its scripts; the root layout on the theme script. Every page renders per request anyway, so nonces cost nothing. Plus HSTS (2 years, subdomains, preload), `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a `Permissions-Policy` denying camera, microphone, geolocation and interest-cohort, `X-Frame-Options: DENY`, and no `X-Powered-By`. The web app asks the API for at most 100 rows a request (`/cves` pages through up to 500).

## Icons and link previews

Generated by `web/scripts/make-og.py` (`npm run og`). The favicon and app icons are a thin `--critical` signal trace on black, a flat baseline with a small spike then a tall one: pixel-snapped on a 16 grid at 16 and 32 (1px and 2px lines), a smooth polyline in the larger icons. The in-page wordmark is separate and unchanged. The link previews (`og.<hash>.png`, animated `og.<hash>.gif`) show the lockup; their names carry a content hash so link unfurlers fetch new images, and `/og.png` / `/og.gif` redirect to the current ones. `docs/banner.png` is the README copy. `/brief-banner.gif` is the current GIF again under a name that never changes (the same script writes it, `npm test` checks the two match), served with `Cache-Control: public, max-age=2592000`, for the header of the Darkwire Brief email, which cannot follow a renamed file. `/px-dark.png` is one #0b0b0c pixel, the same email's tiled background (`public, max-age=31536000, immutable`; `npm test` checks the pixel).

## Motion (all respect prefers-reduced-motion)

- Wordmark (`web/components/Wordmark.tsx`, every parameter in `WORDMARK`): "darkwire" with the real Geist i, only its dot in the status color; ".tech" faint, decorative. Live: ".tech" types in on load and again when a poll finds NEW rows (the cursor right after the last typed character, inside the reserved width), then the cursor and dot blink twice in sync and the cursor goes for good. Stale (last sync over 30 min): dimmed red dot, static. Failing: gray dot, static; the nav reads "Feed unreachable · retrying". Reduced motion: static, solid red dot.
- The wire's 24-hour line: its red "now" dot dims once per poll (`trace.module.css`). Reduced motion: none.
- Wire rows with the red edge: the vendor mark or icon breathes in red (`mark-pulse`, 3s, opacity 1 to 0.3), every row in step, for as long as it is on the page. Opacity only and in about ten steps a second, so it costs no layout or repaint and little else on a page open all day; a hidden tab draws nothing. Reduced motion: steady red.
- The condensed bar's clock ticks seconds; the landing's date line and the nav's UTC time change each minute.
- New rows fade in from the top and get a small red dot left of the headline (in the gutter, so nothing shifts): three pulses, then solid, gone at 10 minutes; expanding the row clears it. Rows that arrive while the tab is hidden pulse on return. More than 5 at once: only the top 5 pulse. No dots on first load. Reduced motion: a solid dot.
- Bar cells fill left to right on first paint and for new rows.
- Landing: the ticker's scramble swap (encode out, decode in) and the wordmark's typing are the only text animations; the trace pulse and the log's typing are part of the activity block. Reduced motion: crossfade, static trace and log.
- Hover: wire rows take `--row-hover` (no border, no radius); other rows and rail items `--surface`. Behind `NEXT_PUBLIC_HOVER_PREVIEW=1` (off by default; on in production), hovering a headline for 550ms, or keyboard focus on the headline link itself, shows the row's summary in a card right of the headline (it flips under it at the viewport edge): `--bg`, 1px `--rule` border, no shadow, no arrow, at most 360px wide and 3 lines, a 120ms fade (none under reduced motion); gone on leave, blur, Esc or scroll; never on touch, never on an expanded row, never without a summary (the list response carries it). Nothing else. Focus: a 1px `--critical` ring on `:focus-visible` only, set globally.
- Nothing else moves. No hover lifts, no bounce, no parallax, no background effects.

## Live updates

- `/wire` and `/` poll `GET /feed?since=<newest last_event_at>&changed_since=<last answered poll, less 3 min>` every 60s, hidden or not, and at once when a poll is overdue as the page is looked at again or the network comes back (`web/lib/poll.ts`). `/feed`, `/status`, `/services` and `/activity` send `Cache-Control: no-store`. No service worker, no feed data in localStorage.
- NEW: a row that is not on screen and is newer than the oldest one that is, or an on-screen row that escalated (became KEV, Critical or EXPLOITED). It counts toward the unseen indicators and gets the new-row dot. It goes to the top, except a late story: outlets and CISA often date a story hours before their feed carries it, so it goes in where its time puts it, as a reload would show it (`web/lib/live.ts`, tested in `web/tests/unit/live.test.ts` and `web/tests/e2e/live.spec.ts`).
- Not new: a source added, an age change, a summary filled in, an EPSS change. The row updates in place, silently.
- Scrolled down on `/wire`, new rows are not inserted above the viewer: a `N new ↑` button under the tabs inserts them, as does going back to the top.
- Home: new rows lead the ticker; a new board event enters the log.
- `/cves`, `/vendors` and `/vendor/[slug]` read their data again every 3 minutes (`useLive` in `web/lib/poll.ts`), keeping filters, sort and open rows. A failed read keeps what is shown; a page that loaded with no data asks for it every minute (`web/components/RetryLoad.tsx`). Tested in `web/tests/e2e/live-pages.spec.ts`.
- Ages update every 60s without a refetch.

## Auto-update on deploy

- `NEXT_PUBLIC_BUILD_ID` is `VERCEL_GIT_COMMIT_SHA` at build time (`dev` locally). `/api/version` returns `{ build }`, no-store.
- Every open page checks it every 5 minutes and reloads a new build at a safe moment: at once if hidden, else on the next switch to hidden, or after 2 minutes idle. Never while a row is expanded or a text field has focus. The URL is kept.

## Unseen-item indicators

- When a poll finds NEW rows while `document.hidden`: the title becomes `(3) darkwire`, or `(3!) darkwire` if any is Critical or KEV, and the favicon's trace turns a brighter red, #ff4d4d (static, never blinking). Both clear when the tab is visible. Nothing stored between visits.
- Opt-in bell: requests Notification permission only on click, one grouped notification for Critical/KEV additions only; never prompt on load. (Not built yet.)
- With a stack set, only stack rows count.
- `/wire?preview=unseen` shows the indicators on demand: 10s after load, two fake rows (one Critical, both titled "Preview: … (not real)") go through the same path as a poll's new rows, on the 24-hour line too, in that tab only (`web/lib/preview.ts`). Nothing is fetched or stored; the poll ignores them.

## Your stack (no accounts)

- `?stack=slug,slug` on every page. Every internal link carries it, so any URL is shareable as-is.
- `?stack=` and `?services=` (and their remembered copies) keep only known vendor / service slugs (`web/lib/stack.ts`, which `npm test` checks against `seed.py` and `services.py`); anything else is dropped. No URL or storage value is ever built into script code: the `<head>` theme script is a constant that reads its allowed names from `<html data-themes>`.
- `/vendors`: vendors by rows this week, the quiet ones last; a toggle per vendor updates the URL; "View my stack on the wire" when any are selected.
- Wire with a stack: "My stack" tab first, stack rows marked on other tabs, and "Nothing critical in your stack today." when that is so.
- "remember on this browser" is the footer's only control, shown only when a stack is set (or already remembered), off by default. When on, localStorage keeps only `{stack, theme}` under `darkwire.prefs`. The URL always overrides it, and a stack arriving in a shared link is never written to storage.
- No service worker, no offline cache, no feed data in the browser.

## Themes

- `?theme=darkwire|amber|phosphor|high-contrast`; darkwire is the default and never written to the URL. Links carry a non-default theme like the stack.
- Every theme redefines the same variables under `html[data-theme=...]` in `globals.css`. Components never know which theme is on.
- Severity stays red and the loudest thing in every theme; high-contrast picks a red that clears 4.5:1 both ways.
- A head script sets `data-theme` before paint (URL first, then a remembered theme). Remembered only with "remember on this browser".

## Keyboard

`j` / `k` move, `enter` expand, `o` open primary source, `/` focus search, `f` kiosk (hide nav and rail, bigger type; also `?kiosk=1`).

## Banned

Purple, indigo, gradients, glassmorphism, glow, blobs, particles, rounded-2xl, Inter as display, emoji, sparkle icons, three-card feature grids, centered hero copy, marketing verbs (unlock, supercharge, seamless, empower), cookie banners, newsletter modals, autoplay, marquees.

## Working rules

- Read `/design-refs/*.png` before touching any page.
- Screenshot your work at 1440 and 390 with Playwright and compare before saying done.
- Screenshots in `design-refs` say where their data came from (local DB or prod) in the commit message or the report that cites them. Never hand-edit rows in a database used for review screenshots without reverting the edit afterwards.
- Stop local servers when done, including their child `node` processes (stopping the shell can leave `next start` running); never leave a build pointed at the prod API running.
- `npm run lint`, `npm test` and `npm run build` clean before every commit (in `/web`); API tests with `python -m unittest discover -s tests` (in `/api`). `npm run test:e2e` (Playwright, against a running site; `BASE_URL` to target production) checks that malicious URL and storage values run nothing.
- Real RSS from the first commit. No mock data in the repo.
- Small commits, one page or one component each.
- Any bulk change to production data (more than one row) runs as a logged dry run first, with explicit stop conditions, and applies only after approval.
- No production data change runs on Claude Code's own initiative. Follow-up fixes discovered during a task are proposed and wait for approval, even when small.
