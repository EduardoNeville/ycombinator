# ycombinator — hosted server brief

Brief v1, 2026-12-15. Hosted service `ycombinator` (compose project `openoid-gateway`) on phalanx, registered at `https://gateway.openoid.eduardoneville.com` as provider `ycombinator`.

## Identity
- canonical provider id: `ycombinator` (gateway registry and this repo's `PROVIDER.id` agree)
- directory: `~/projects/openoid-servers/ycombinator` (GitHub `EduardoNeville/ycombinator`)
- display name: Y Combinator
- replaces: the paid `ycombinator` catalog listing (6 endpoints, $0.01/call, x402 on eip155:8453 / eip155:143)
- category: lead-generation / company-enrichment (jobs endpoint: data)

## Agent metadata
- keywords: yc companies, y combinator, startup directory, yc founders, startup founders, yc partners, yc jobs, startup jobs, work at a startup, yc batch, founder search, yc people, company profile, yc directory
- aliases: yc, ycombinator, y combinator directory, seed-stage startups, yc company search, workatastartup
- not_for: funding amounts or valuations; contact emails or phone numbers; job applications (`applyUrl` needs a YC login, only public listing URLs are returned); founder or staff profiles via `get_person_detail` (only YC partners have profile pages); deep pagination past 1000 Algolia hits; stable logo or video URLs (signed S3 links expire within ~1 hour)

## Endpoints
6 endpoints, canonical ids `<provider slug>--<operation>` (e.g. `ycombinator--search_companies`). Table generated from `handler.mjs` rows; these are the canonical ids the gateway returns in `discover`/`inspect`. Raw repo ids differ in hyphenation (`ycombinator--search-companies`) and are accepted by the gateway as aliases; `POST /v1/run` on this server itself expects the raw repo id because the gateway forwards `repo_id`.

| canonical id | name | description (from handler.mjs) |
|---|---|---|
| `ycombinator--get_company` | Get YC company profile | Retrieve full details for a YC company by its slug. Returns the company profile including founders with bios, social links, team size, batch, description and YC video URLs. |
| `ycombinator--get_partners` | List YC partners | List every person on the YC people page (President & CEO, Partners, Founders and staff sections) with name, slug, title, section, short bio and photo URL. One request returns the complete list, no pagination. |
| `ycombinator--get_person_detail` | Get YC partner profile | Detailed profile of one YC partner by slug: full biography, title, quote, founder quotes, social handles, achievement stats, associated companies, blog posts, press articles, tweets, videos and YC Library articles. Founder and staff slugs return not-found. |
| `ycombinator--search_companies` | Search YC companies | Search and filter the YC company directory. Returns paginated results with company metadata including name, batch, industry, team size and hiring status. An empty query returns the full directory in default order. |
| `ycombinator--search_founders` | Search YC founders | Search the Y Combinator founder directory (~14,000 public founders) through the same Algolia index ycombinator.com/founders uses. Returns paginated founder records with name, current title and company, batches, industries and region. |
| `ycombinator--search_jobs` | Search YC startup jobs | List job openings at YC-backed companies from workatastartup.com, filtered by role category. Returns up to 30 jobs with title, salary range, location, and company details. |

## Runtime contract
- `PORT` env (container sets `8080`; server default `8080`), `HOST` env (container sets `0.0.0.0`; server default `0.0.0.0`)
- `GET /health` → `{"ok":true,"provider":"ycombinator","endpoints":6}`
- `GET /openapi.json` → OpenAPI 3.1.0 document with `/health`, `/openapi.json` and `/v1/run`, plus `components.schemas` keyed by endpoint id
- `POST /v1/run` `{"endpoint":"<repo id>","input":{…}}` → `{"ok":true,"endpoint","data"}` or `{"ok":false,"error":{"code","message"}}`; `input` must be a JSON object
- HTTP status map: `400` `invalid_input` (malformed JSON/body, non-POST `/v1/run`, bad input or unknown role), `404` `not_found` (unknown endpoint or route), `502` `upstream_error` | `upstream_invalid` (unexpected errors are masked to this), `504` `timeout`
- body limit 64 KiB; upstream timeout 20 s default and one overall 20 s Algolia budget shared by the key-page fetch, the query, the `401`/`403` key re-read and the retry (under the gateway's 25 s ceiling; each request capped at `min(per-request cap, remaining)` and an exhausted budget raises `timeout` → `504`); follows redirects
- cache: in-process 5-minute TTL keyed by URL, true LRU capped at 16 entries, single-flight coalescing of concurrent identical fetches (errors propagate, never cached); one upstream request per handler call, except a `401`/`403` fresh key re-read that bypasses the cache and one re-query when the public key rotates

## Upstream
- `https://www.ycombinator.com` — `/companies/<slug>` and `/people` and `/people/<slug>` pages (`data-page` props); `/companies` and `/founders` supply the public Algolia key
- `https://www.workatastartup.com` — `/jobs/role/<role>` page (`data-page` props)
- Algolia `https://45BWZJ1SGC-dsn.algolia.net/1/indexes/<index>/query` — `YCCompany_production`, `YCUsers_production` (and `YCCompany_By_Launch_Date_production` mapped in `lib.mjs`)
- User-Agent: `OpenoidBot/0.1 (+https://openoid.eduardoneville.com; free ycombinator stand-in)`; response cap 4 MB
- robots: `www.ycombinator.com` disallows `/companies?*`, so filtered company pages are not scraped (search goes to the Algolia index the site itself calls); `/companies/<slug>` is allowed; `www.workatastartup.com/robots.txt` allows everything
- quirks: the Algolia key is a public search key read from the YC page and re-read on `401`/`403` (YC rotates it; embedded keys expire in early 2027); page data is escaped JSON inside `<div data-page="...">`; workatastartup silently falls back to `eng` for unknown role slugs, so the handler validates roles against an alias table; Algolia serves only the first 1000 hits (founders past the window raise `invalid_input` with `maxPage`, companies return an empty list); batch filters need full batch names ("Winter 2024", not "W24"); founder search is single-token; signed S3 video/avatar URLs expire within an hour; no proxies, CAPTCHA solving or other retries

## Secrets
None. Keyless; no env vars beyond `PORT`/`HOST`. The Algolia public search key is read from YC pages at runtime, not configured.

## Hosting
- compose service `ycombinator` in `~/projects/openoid-gateway/deploy/docker-compose.yml` (project `openoid-gateway`), internal port `8080`, command `node /srv/servers/ycombinator/server.mjs`
- image `ghcr.io/eduardoneville/openoid-servers:${OPENOID_GW_TAG:-latest}` (Node 24 slim, no deps); `mem_limit: 192m`, `cpus: 0.5`, `restart: unless-stopped`, `no-new-privileges`, `cap_drop: [ALL]`
- image healthcheck: `GET http://127.0.0.1:8080/health` every 15 s; backend address `http://ycombinator:8080` in `deploy/servers.json` on the private `openoid-gw-net`
- gateway route `https://gateway.openoid.eduardoneville.com` as provider `ycombinator`, keyless
- deploy: parent bumps this submodule and regenerates `registry/registry.json` via `scripts/build-registry.mjs`; CI builds the shared image and recreates the stack

## Verification
- `node test/smoke.mjs` (live, 6 handlers, 8 upstream requests) → `59 ok`, exits 0
- `node test/contract.mjs` (offline HTTP contract, no upstream calls) → `contract ok`, exits 0
- contract check: `GET /health` reports `provider: "ycombinator"`, `endpoints: 6`; `GET /openapi.json` has 6 `components.schemas`; `POST /v1/run` with `{"endpoint":"ycombinator--search-companies","input":{"query":"stripe","limit":1}}` returns `ok: true` and `data.companies[0].name === "Stripe"`
- both must pass before the gateway registers the provider

## Pointers
- `UPSTREAM.md` — reverse-engineering brief for the paid listing (historical: origin probes, ODP input specs)
- `README.md` — what it replaces, how to run it, measured gaps vs the paid listing
- `AGENTS.md` — rules for editing this repo
