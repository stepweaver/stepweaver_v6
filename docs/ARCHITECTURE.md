# Architecture

Current shape of λstepweaver. This describes the application in the repository. Items under "Intended improvements" are not guarantees.

## Application and routes

SvelteKit App Router-style file routes, grouped under `src/routes/(marketing)` so the shell layout does not appear in the URL. The Cloudflare adapter is configured in `vite.config.ts`.

| Route                      | Role                                                                                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`                        | Short introduction, operator card, Matrix Link, signature background. Primary action is Open Terminal. Secondary is Résumé. Writing and About are linked. Contact is a supporting link. A writing section renders when the catalog is available. |
| `/about`                   | Professional narrative from canonical identity data                                                                                                                                                                                              |
| `/services`                | What I Do. In the primary nav. Absent from homepage actions and the default command palette                                                                                                                                                      |
| `/writing`                 | Published Notion index, tag filter, pagination. Links to the Field Journal                                                                                                                                                                       |
| `/field-journal`           | Public walking mileage. Its own loader. Not a second CMS                                                                                                                                                                                         |
| `/writing/[slug]`          | Article. Legacy title slugs redirect to the canonical slug                                                                                                                                                                                       |
| `/writing/p/[pageId]`      | Permanent redirect to the canonical article slug                                                                                                                                                                                                 |
| `/writing/rss.xml`         | First-party RSS feed                                                                                                                                                                                                                             |
| `/resume`                  | HTML résumé. Download is `static/weaver_resume.pdf`                                                                                                                                                                                              |
| `/resume/draft.pdf`        | Redirects to that same PDF                                                                                                                                                                                                                       |
| `/contact`                 | Consulting, hiring, and general. SvelteKit form action                                                                                                                                                                                           |
| `/terminal`                | Command console                                                                                                                                                                                                                                  |
| `/dice-roller`             | Standalone roller. Shares the dice engine with terminal `roll`                                                                                                                                                                                   |
| `/work`                    | Curation page. `noindex`. Lists only approved public cards                                                                                                                                                                                       |
| `/work/[slug]`             | Public case study or public record card. Anything else is a 404 with no record body                                                                                                                                                              |
| `/privacy`                 | On-site privacy page                                                                                                                                                                                                                             |
| `/lab` and paths under it  | 301 to `/terminal`                                                                                                                                                                                                                               |
| `/play` and paths under it | 301 to `/dice-roller`                                                                                                                                                                                                                            |
| `/carrier-journal`         | 301 to `/field-journal`, including old subpaths. The daybook, lab, and footwear apps are not restored                                                                                                                                            |
| `/field-journal/*`         | 301 to `/field-journal`                                                                                                                                                                                                                          |
| `/api/chat`                | λlambda                                                                                                                                                                                                                                          |
| `/api/weather`             | Terminal weather                                                                                                                                                                                                                                 |
| `/sitemap.xml`             | Public paths only                                                                                                                                                                                                                                |

Primary nav is About, What I Do, Writing, Resume, Contact. The wordmark goes home. Work stays in the footer. Field Journal is not in the primary nav. The command palette and terminal `cd` include it as a static destination. The default list in `src/lib/data/navigation.ts` matches that. Search can still resolve `/work` and `/services`.

The marketing layout (`src/routes/(marketing)/+layout.svelte`) mounts the navbar, footer, command palette, λlambda launcher, signature background, and a short page fade. The fade skips the terminal and `prefers-reduced-motion`.

## Client and server boundaries

Server-only modules live in `src/lib/server`. They read credentials through `readServerEnv`. Public pages receive already-selected data from `load` functions.

`src/lib/seo/origin.ts` exports only the public origin so client components can build canonical URLs without importing the project catalog. Sitemap and JSON-LD live in `src/lib/seo/site.server.ts`. `pnpm build` runs `scripts/check-client-publication.mjs`, which fails if registry source filenames appear in the client JavaScript.

`hooks.server.ts` sets `nosniff`, `DENY` framing, a strict referrer policy, a permissions policy that disables camera, microphone, and geolocation, and HSTS on non-dev HTTPS responses. Content Security Policy is the SvelteKit `csp` block in `vite.config.ts` (`mode: 'auto'`).

## Data loading

Marketing `+layout.server.ts` loads JSON-LD and the approved project cards for the command palette. It does not read the writing catalog, and it does not register `app:home-writing`. Static navigation lives in the client. Project cards stay on that server load so the private registry is not shipped to the browser.

The command palette requests `GET /api/palette/writing` the first time it opens. That route calls `getWritingCatalog` and returns published entries. The palette searches `slug`, `title`, `excerpt`, and `tags`. The same payload includes `date`, `updated`, and the catalog `status` for the terminal. The browser keeps a successful response for the visit and does not request it again when the palette opens again. A failed response is not kept, so the next open tries again. Pages, approved projects, and themes stay searchable while that request is in flight or unavailable. The response is `cache-control: no-store`.

Opening `/terminal` does not read the writing catalog. The console calls that same endpoint the first time a command needs published posts: shell `codex`, and inside codex `ls`, `dir`, `grep` or `filter` with a tag, and `cat` with a number or slug. A successful response, including an empty or unconfigured catalog, is kept for that visit to the console and one in-flight request is shared. A failed response is not kept. While that request is open, the prompt says writing is loading and Enter does not run another command. Text typed during the wait stays in the input. The waiting command is then applied in the mode where it was typed. `help`, `resume`, `cd` (including `cd writing` and `cd resume`), and the other shell commands do not request it. Codex `help`, `pwd`, `clear`, and `exit` do not either. There is no writing completion.

The homepage reads the writing catalog on its own non-blocking path: at most 300ms for KV, and no wait for Notion. A cold homepage shows the profile plus a loading notice and retries the `app:home-writing` dependency three times, four seconds apart. That dependency is only on the homepage load.

`/writing`, article pages, RSS, and `/writing/p/[pageId]` wait for a bounded catalog fetch so the response can be server-rendered. A cached article body is loaded only when a fresh publication catalog includes the page. An uncached body waits for a published-set read in that request before Notion blocks are fetched.

Chat loads writing context with the same non-blocking option. Public project cards come from the in-memory allow-list.

## CSS and theme

Global CSS is `src/app.css`, layered as reset, tokens, theme, base, typography, components, utilities. Feature styling stays in component `<style>` blocks. There is no Tailwind configuration in this tree.

Themes are `data-theme` values from `src/lib/theme/themes.ts`: dark, light, and the novelty palettes copied into `src/lib/styles/themes.css`. `static/theme-init.js` applies the stored theme before paint. The signature background is two canvases (circuit traces and λ). It stops the animation loop when `prefers-reduced-motion` matches. The operator portrait uses `stephen-weaver-portrait.webp` except in Skynet mode, when it switches to the square `skynet-portrait.webp` without the headshot crop. The Skynet portrait is requested only while that theme is active.

## Identity and résumé

`src/lib/data/identity.ts` is the shared professional identity: name, λstepweaver, title **Business Systems Developer & Systems Integration Consultant**, location, email, and public links. Résumé chronology lives in `src/lib/data/resume-data.ts` and drives the HTML résumé and the λlambda brief.

The file visitors download is `static/weaver_resume.pdf`, linked as `/weaver_resume.pdf`. `/resume/draft.pdf` responds with a 308 to that file. `src/lib/resume/pdf.ts` can still build a text PDF for unit tests. It is not the download.

## Writing

Notion remains the CMS. `src/lib/server/writing/notion.ts` queries the 2025-09-03 data source when the database exposes one, and otherwise the 2022-06-28 database query. Only `Status = Published` is ingested. Each Notion operation has an eight-second budget, manual redirects, and pagination capped at 20 pages. A truncated or malformed success throws and does not replace a good cache entry. An actually empty Published catalog may replace the previous catalog.

Slug resolution for a published page:

1. Frozen page id in `src/lib/writing/slug-registry.ts` (ten URLs audited 2026-11-09)
2. A rich-text `Slug` property, when one exists and the page is not frozen
3. `slugify(title)`, matching the historical permalink rule

`/writing/p/{pageId}` redirects to the canonical slug. A title-derived slug that differs from the canonical slug redirects to it. New pages keep the title slug until their page id is added to the registry. Add that id before renaming the title.

Public catalog and sanitized article blocks are cached. See [OPERATIONS.md](OPERATIONS.md) for freshness. Hyperlinks in rich text are limited to safe protocols. Rendered text is escaped Svelte text.

## Field Journal

`/field-journal` reads the existing Notion database named by `NOTION_CARRIER_JOURNAL_DB_ID`. It does not create a database, write rows, or load on the homepage, writing archive, or sitemap fetch. The writing archive only links to the route. Reflections stay ordinary posts filtered with the existing `Field Journal` tag.

The public allowlist is `Date`, `Miles Walked`, `Publish Public`, and `Weight Lbs`. The query sends those property ids as `filter_properties`. Recorded mileage or weight qualifies automatically; the legacy `Publish Public` checkbox is retained only for compatibility with historical marked rows. Page ids, titles, notes, individual weights, and every other property are dropped before caching. The cached value is `journal:v2:{databaseId}:public-mileage` in the same KV binding as writing. It stores mileage rows, derived weight change and monthly baseline-relative changes, not absolute weigh-ins or mileage totals.

Weight change is the latest valid published weigh-in minus the earliest, after sorting by `Date`. A weigh-in counts when miles are blank. Blank, zero, negative, and invalid weights are skipped. Fewer than two valid published weigh-ins leaves the change unset, and the page omits the stat. The public page emphasizes the total weight lost and charts signed monthly changes relative to the first authorized weigh-in, with a zero baseline and the latest valid observation in each recorded month. Loss moves downward; actual gains remain visible. Absolute weights and individual weigh-in dates are not included in the weight trend. The public page shows the 2,500-mile goal alongside lifetime recorded public miles; period history details are collapsed by default. Distance charts initially show the last six monthly or eight weekly buckets; the weight chart shows the last six relative trend points. Earlier periods are available on demand and expanded tables list the newest records first. Lifetime totals and the original weight baseline are independent of chart range.

A snapshot is served only while it is younger than five minutes (`JOURNAL_PUBLICATION_WINDOW_MS`). If Notion then fails, the page says the record is unavailable. It does not keep an expired copy. Malformed or truncated responses fail the same way. An actually empty public query is an empty journal.

`JOURNAL_SOURCE=fixture` serves synthetic rows and a fixed clock of 2026-11-26. That source is ignored when the production build sets `dev` to false. Playwright sets `STEPWEAVER_E2E=1`, which in development makes service keys come from the process environment instead of platform bindings. It sets this fixture source, clears the Notion key and database id, and runs a second server with `JOURNAL_SOURCE=unavailable`. The owner reports that the existing database is shared with the integration and that `/field-journal` is working. The browser suite does not call that database.

Mileage math lives in `src/lib/journal/mileage.ts`. Weeks start on Monday. The current day is `America/Indiana/Indianapolis`. Stored `YYYY-MM-DD` values are calendar dates. Missing mileage is omitted. Zero is kept and is not a walking day. Duplicate dates or invalid mileage reject the total and name the dates.

`/payroll` is a separate private reader of the same database. It is not linked, not cached in the public mileage snapshot, and not indexed. Its allowlist is `Date`, `Start Time`, `End Time`, `Lunch Minutes`, `Lunch Start`, `Amazon Delivery`, `Private Note`, `Miles Walked`, `Weight Lbs`, and `Publish Public`. `Hours Worked` and `Night Hours` are not read. Optional `Paid Leave Hours` (number, decimal hours) is read privately: leave counts toward pay and contractual thresholds but not hours worked. All recorded Sunday tours count as Amazon delivery; the checkbox also marks non-Sunday Amazon assignments. Clock rings are USPS decimal hundredths (`10.02`, `15.71`). Legacy `HH:mm` rows still parse, and the page presents both as decimals. A pay period and week come from the 2026 postal calendar, not from the position of the week in the year. A signed-in `?/addEntry` action validates one tour and creates a new Carrier's Log page through the existing properties, always with decimal rings. Optional miles and weight travel with that create; empty miles and weight stay blank and are never stored as zero. Journal aggregates include recorded measurements automatically. The legacy publication flag is set by the server, not by a form control. A signed-in `?/saveFieldJournal` action patches only `Miles Walked`, `Weight Lbs`, and `Publish Public` on an existing page and leaves clock rings and `Private Note` untouched. Successful Field Journal writes invalidate `journal:v2:{databaseId}:public-mileage`. The public Field Journal allowlist is unchanged and still never receives payroll columns, schedules, private notes, or individual weigh-ins. Hours, overtime, penalty, Sunday premium, and night differential are derived on the server. Sunday premium follows the calendar and the clock, separate from Amazon delivery. Holiday pay follows the PTF rule: it is inside the straight-time rate, with extra half-time only for work on December 25. The annual projection uses finished Saturday–Friday weeks only. Official statements replace the estimate for the weeks they cover. In development those statements come from `PAYROLL_HISTORY_FILE`. In production they come from the private `PAYROLL_HISTORY_KV` binding, key `carrier-payroll-history-2026`. A Worker variable is limited to 5 KB, and the history file is larger than that, so `PAYROLL_HISTORY` is not the production source. Sunday and night hours are not added to working hours, and non-scheduled cross-foot hours are not working hours. Premium line totals divide the full-time annual salary by 2,080 before rounding. Rates are read from the private database named by `NOTION_CARRIER_PAY_RATES_DB_ID`. A signed-in session can add a new effective-dated row. That write does not update or delete older rows. The rate read is not cached with the public mileage snapshot. `/payroll` shows a passphrase form until a signed session cookie is valid. Development mode does not skip that form. Missing `PAYROLL_ACCESS_KEY` or `PAYROLL_SESSION_SECRET` keeps the page closed in every environment. The response is `private, no-store`.

Work Performed and Cross Craft are synchronized on the same tour row. The estimated remedy uses the effective-dated regular hourly rate and stays out of contractual gross; no grievance reconciliation is required. See `docs/CROSS_CRAFT.md`.

## Metadata

The root layout resolves one page description through `resolvePageMetadata` and renders it with `src/lib/components/seo/PageMeta.svelte`. A client navigation replaces that head block. Open Graph and Twitter tags stay on that component: title, description, type, URL, site name, locale, image URL, width, height, type, and alt text, plus article dates and tags when the page is an article.

The sharing image for every current page is `static/images/lambda-share.jpg` (`/images/lambda-share.jpg`). `src/lib/seo/share-image.ts` records its URL path, 1200×630 dimensions, `image/jpeg` type, and alt text together. The alt text describes that mark: a green pixel lambda above a terminal. It does not say the picture contains an article or project title. Notion cover URLs are not used as social images. There is no per-article image renderer.

`src/lib/seo/metadata.spec.ts` checks the metadata object. `e2e/metadata.e2e.ts` checks the initial HTML, client navigation, and the served JPEG. Those tests do not call Facebook, X, LinkedIn, or Slack. Those products cache and crop previews on their own.

`SITE_ORIGIN` in `src/lib/seo/origin.ts` is `https://www.stepweaver.dev`. Canonical links, Open Graph URLs, sitemap locations, RSS item links, and JSON-LD `url` values use it. The origin is not taken from the request host. `stepweaver.dev` and `www.stepweaver.dev` are both same-site hosts for article links and Turnstile. This repository does not contain the apex-to-www redirect.

On 2026-11-25, `https://stepweaver.dev/` returned 307 with `Location: https://www.stepweaver.dev/`. The HTML, sitemap, and RSS then served from www still published `https://stepweaver.dev`. That is the deployed site. This branch publishes the www origin, which matches that redirect target. The check did not identify the Worker and did not call a social-preview crawler.

## Article publication

A listing catalog is not publication. `/`, `/writing`, RSS, the sitemap, and `GET /api/palette/writing` may show a previously published title for five minutes, or for up to 30 minutes when Notion is down. The terminal codex reads that endpoint when a writing command needs the list. That list never authorizes an article body.

`getPublicationCatalog()` returns a catalog only when `status` is `ok`: Notion succeeded less than five minutes ago (`FRESH_MS`), or the source is the fixture catalog. A stale catalog, including one kept because Notion failed, is not returned.

`/writing/[slug]` uses one request-scoped read (`loadArticleBySlug`):

- A body already stored for that page's `revisedAt` may be served from the fresh catalog with no further Notion read. `revisedAt` is the full Notion `last_edited_time`. The display field `updated` is only the calendar day, so two edits on the same day do not share a body cache key.
- A missing body does not treat that fresh catalog as permission to call the Notion blocks API. The request performs a published-set read and fetches blocks only when that read still includes the page. If the catalog read above already waited on Notion, it is not repeated.
- If that read fails, the response is 503. If it omits the page, the response is 404. Neither response includes the article title or article sharing metadata.
- If the read includes the page and the block fetch then fails, the page may still render the title and say the text is unavailable.

`/writing/p/[pageId]` and a legacy slug respond with 301 only when a fresh catalog maps them to a published slug. This app does not set a short cache lifetime on that redirect. Clients may store a 301 longer than five minutes. The destination article is checked on its own request.

A successful article response sends `cache-control: public, max-age=60`. A shared cache can replay that HTML for 60 seconds after the origin created it. Error responses send `no-store`. A cached body can therefore remain available until the fresh catalog window ends, plus up to 60 seconds of HTTP caching. Unpublishing is not instantaneous. After a failed Notion read, an isolate backs off for 30 seconds, so another uncached article attempt in that interval also fails closed instead of using the listing cache.

Body keys are `writing:v1:{databaseId}:blocks:{pageId}:rev:{encoded revisedAt}`. Keys from the previous schema, which ended in the calendar date, are not read. Catalog snapshots that omit `revisedAt` fail validation and are refetched. KV expires orphaned keys after 30 minutes. Deleting a key does not clear memory in an isolate that already holds the entry.

## Project publication

Two fields stay independent:

- **Publication** is `draft` or `public`. `APPROVED_PUBLIC_SLUGS` in `src/lib/projects/publication.ts` is the only permission. It is empty.
- **Registry status** (`live`, `demo`, `coming-soon`, `archived`) is stored on the private catalog and is ignored by public readers.

`getPublicWorkCards()` is the collection for `/work`, the sitemap, structured data, the command palette, and λlambda. `getPublicWorkPage()` returns null for missing and unpublished slugs, and the route turns that into one 404. The private catalog is `src/lib/projects/registry.json` (23 metadata rows). One case-study body, `stepweaver-dev`, exists in `src/lib/projects/data/stepweaver-dev.ts` and stays unpublished with the rest. Full legacy case-study bodies remain in `stepweaver_v5`.

Before a slug is added to `APPROVED_PUBLIC_SLUGS`, confirm all of the following:

- Live URL reachable, or an explicit decision that there is no demo
- Core user flow working
- Screenshots accurate
- Code or repo link valid
- Deployment owner known
- No secrets or sensitive data in the public write-up
- Status and outcomes match what can be shown
- Relevance to the consulting services

A retired project may become a historical case study with no demo button. That still requires this review. Candidate names from the rebuild are a queue, not an approval.

## Terminal

Domain logic is in `src/lib/terminal` (parser, commands, session, history, routes, Codex, contact wizard, blackjack, adventure). Presentation is `Console.svelte` and `TerminalPage.svelte`.

Shell commands: `help`, `clear`, `resume`, `cd`, `codex`, `roll`, `weather`, `snow`, `environment`, `rain`, `glass`, `heat`, `fog`, `storm`, `contact`, `chat`, `blackjack`, `zork`, `cancel`. `cd` only resolves destinations in `src/lib/terminal/routes.ts`, plus `codex` → writing and `dice` → dice roller. Routes this app does not serve are rejected. `cd` does not read the writing catalog. `codex` requests `GET /api/palette/writing` on first use, then `ls`, `dir`, `grep`, `filter`, and `cat` reuse that response. Until that response arrives, the console shows "Loading writing" and will not start contact, a game, or another command. Text typed during the wait stays in the input. The request aborts after 20 seconds if the response or its body has not finished. That timeout, like any other failure, says writing could not be loaded and the next writing command tries again. Blackjack and the adventure keep their own modes, including adventure save and restore in `localStorage`. Dice history uses the same engine and storage key as `/dice-roller`.

The desktop prompt sits at the end of the transcript. Narrow viewports keep the input in a sticky console frame. Effects (weather, chat, contact send) run in the browser with a 20 second abort.

## λlambda

The site launcher and terminal `chat` both `POST /api/chat`. `src/lib/server/lambda/brief.ts` builds one public brief from identity, résumé fields, published writing, and `getPublicWorkCards()`. The prompt states that λlambda is an assistant and is not Stephen. With no `GROQ_API_KEY` and no `OPENAI_API_KEY`, the route returns that brief in plain language. With a key, Groq is tried first and OpenAI second. Provider calls are bounded, responses are `no-store`, and the route checks `Origin`.

Per-IP limiting is the `CHAT_RATE_LIMITER` binding (20 requests per 60 seconds). The site-wide daily attempt counter is the `LambdaDailyBudget` Durable Object. `effectiveDailyAttemptCap` is 200 through 13 December 2026 UTC and 100 from 14 December 2026 00:00 UTC, matching the announced Groq free-tier daily request count. That cap is attempts, not tokens. There is still no spend alert or provider circuit breaker. The per-IP limiter can exceed the announced 10 requests per minute; a Groq 429 falls through to OpenAI and spends another attempt.

## Environment

`Snowfall.svelte` draws the environmental canvas above the signature circuit and λ sprite. It mounts only while environmental effects are enabled and the visitor has not requested reduced motion. The header control is one Effects on/off toggle. There is no temperature readout, weather badge, or location picker.

The shared observation is Granger, Indiana. The client requests it from `GET /api/weather` with fixed coordinates and no forecast, and only while effects are enabled, motion is allowed, and the tab is visible. One request is in flight at a time. It waits 10 minutes between requests, matching the server cache. A failed lookup keeps the previous reading. That reading stops driving automatic scenes after 30 minutes, which is three missed refreshes. Residuals then melt and dry instead of vanishing. A city lookup in the terminal does not replace the Granger reading.

Automatic mode chooses snow, rain, heat, fog, mist, or a thunderstorm from the condition text, temperature, humidity, and wind. Manual commands ignore that reading until `environment auto`:

- `environment auto`, `environment status`, `environment off`
- `snow` with `light`, `heavy`, `blizzard`, `off`, `clear`, `auto`, `status`
- `rain`, `rain light`, `rain heavy`, `rain off`
- `glass on`, `glass off`
- `heat`, `heat off`
- `fog`, `fog off`
- `storm`, `storm off`

`snow light`, `snow`, `snow heavy`, and `snow blizzard` do not melt or take wind from a stored warm observation. Blizzard uses its own crosswind. Rain, heat, fog, glass, and storms are the same kind of manual scene. Glass is optional and stays off until `glass on`. Turning one manual scene off holds a clear scene so Granger cannot immediately replace it.

Snow drifts and rain wetness share cached surface rectangles, measured on navigation, resize, and scroll, not on every frame. Channels blend over about 2.4 seconds. Snow caps stay 300 desktop and 100 mobile, at 8 / 20 / 40 flakes per second before the mobile scale. Rain, splashes, droplets, heat columns, and fog wisps use their own fixed pools. Thunder is a slow bolt with at least 6.5 seconds between blooms. Nothing samples the page or applies a full-frame CSS filter.

`snow off`, `environment off`, and the Effects toggle remove the canvas and stop weather requests. The choice is stored in `localStorage` under `stepweaver-environment`. With no stored choice, reduced motion keeps the effect off. The signature background is independent of this toggle. `/payroll` does not mount the effect. The loop stops while `document.hidden` is true. The canvas backing store is 1 CSS pixel per pixel and is displayed with `image-rendering: pixelated`.

Development fixture mode can answer Granger with `fixture=clear|snow-light|snow|snow-heavy|blizzard|rain-light|rain|rain-heavy|storm|fog|mist|heat`. Production ignores that parameter. The unnamed fixture stays a clear 42°F day.

## Weather and contact

Weather is `GET /api/weather`. The handler checks `WEATHER_RATE_LIMITER` (30 per 60 seconds), then `lookupWeather`. Geocoding uses OpenWeather. Current conditions and the forecast are requested together. Forecast lines are one row per local calendar day, using that day's high, low, and the sample nearest local noon, for up to five days. Every row uses the single `timezone` offset from the current observation. The forecast does not change that offset when the window crosses a daylight-saving transition, and the app does not load a timezone database. Missing humidity, wind, and forecast temperatures are shown as unavailable. A real zero is kept. If the city offset is missing, the forecast is not labeled as local time. Ambiguous city names return a numbered choice. A weather command with no city reads Granger, Indiana. The site does not request device location. Successful lookups are cached in Worker memory for 10 minutes. The cache is per isolate. The ambient effect asks for current conditions only; a forecast is requested only when the terminal command asks for one.

Contact is the default form action on `/contact`. The page form submits it with `enhance`. The terminal wizard posts that same action with `accept: application/json` and `x-sveltekit-action`, then reads the body with `deserialize` from `$app/forms`. There is no second contact endpoint. Shared field rules are in `src/lib/contact/fields.ts`. The server checks origin, body size and read time, the `CONTACT_RATE_LIMITER` binding (5 per 60 seconds), honeypot, minimum form age, Turnstile (hostname plus action `contact`), and then sends through the `CONTACT_EMAIL` binding. Production fails closed when the rate limiter, Turnstile secret, email binding, or sender and recipient addresses are missing. `CONTACT_EMAIL_ADAPTER=mock` works only in development.

The terminal shows the action's `message`. It clears the draft and returns to the shell only when the result type is `success` and the contact payload has `success: true`. An HTTP status or a success type without that flag is not treated as delivery. Validation failure, provider failure, an action error, a redirect, a body that cannot be deserialized, and a network failure keep the draft in contact mode. The visitor can send again, edit, or cancel. The terminal still sends `cf_turnstile_response`, and the server still checks it before mail is attempted.

## Verification

`.github/workflows/ci.yml` runs on push and pull request. It installs with `pnpm install --frozen-lockfile`, then `pnpm verify` (type check, unit tests, production build, and the client publication check inside that build), then `pnpm lint` (Prettier, then ESLint), then `pnpm exec playwright install --with-deps chromium` and `pnpm test:e2e`. A failed check fails the job. A failed browser run uploads the HTML report, traces, and screenshots for 14 days.

Playwright starts the two development servers in `playwright.config.ts`. Both set `STEPWEAVER_E2E=1`, fixture writing, `WEATHER_SOURCE=fixture`, mock contact mail, Turnstile test keys, and empty model keys. Port 4173 sets `JOURNAL_SOURCE=fixture`. Port 4174 sets `JOURNAL_SOURCE=unavailable`. The default project uses Chromium. `mobile-webkit` runs the mobile navigation file in WebKit. CI installs Chromium. A local WebKit run needs the Playwright WebKit browser already installed. No production credentials are provided. Passing those runs does not prove the production Worker, Notion, email, Turnstile, OpenWeather, the model providers, or a physical phone.

## Decisions and trade-offs

- Native CSS and a copied theme palette, instead of Tailwind.
- Notion stays the CMS. Stable URLs for the audited articles are a code registry because the database has no required Slug property.
- Writing cache favors a fast homepage over instant global consistency.
- Project metadata is in the repo so publication can be reviewed in Git. Case-study prose for the old catalog stays in v5 until an approval copies one on purpose.
- D1, Drizzle, and authentication are absent. Current features do not require them.
- Lab tools, Play, and the old project-led homepage are retired as public surfaces of this app. Their repositories and data stores are untouched.
- Cloudflare Email Service replaced SMTP. The Worker rate-limit bindings replaced the old KV counters for contact, chat, and weather.

## Intended improvements

These are recorded so they are not mistaken for current guarantees:

- Verify the production Worker, KV, email, Turnstile, and a live forecast. Repository tests do not attach those bindings.
- Confirm the live Groq account limits page. The 100-attempt cap from 14 December 2026 follows the announced email, not a limits-page screenshot from this checkout.
- CarrierCycle KV remains the writer until `CARRIER_CYCLE_AUTHORITY=durable-object` is set after an approved import. See `docs/CARRIERCYCLE.md`.
- Register new article page ids before title changes, or adopt a Notion Slug property as the source for pages that are not already frozen.
