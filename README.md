# ycombinator

Free stand-in for the paid `ycombinator` API listing in the Openoid catalog (6
endpoints, listed at $0.01/call). Native Openoid free handlers, no key, no
account, no payment. Sources are the public Y Combinator directory pages and the
Algolia search index those pages publish; see `BRIEF.md` for the measurements and
`AGENTS.md` for the contract.

## Run it

```sh
node server.mjs            # PORT env, default 8080
curl -s localhost:8080/health
curl -s localhost:8080/openapi.json
curl -s -X POST localhost:8080/v1/run -H 'content-type: application/json' \
  -d '{"endpoint":"ycombinator--search-companies","input":{"batch":"Winter 2024","industry":"Fintech","limit":3}}'
node test/smoke.mjs        # live origin, prints "59 ok", exits 0
```

`POST /v1/run` answers `{ ok: true, endpoint, data }` or
`{ ok: false, error: { code, message } }` with `400 invalid_input`, `404
not_found`, `502 upstream_error|upstream_invalid`, `504 timeout`.

## What is here

`handler.mjs` exports `PROVIDER`, `ENDPOINTS`, `HANDLERS` in the shape
`~/projects/openoid/src/free-data.mjs` uses, so Openoid can serve these rows as
native free handlers. Each handler lives in `endpoints/<id>.mjs` and imports the
shared helpers in `lib.mjs` (fetch with a byte cap and a 5-minute cache, the
`data-page` props parser, the Algolia client). Node 22 built-ins only, no
dependencies.

| endpoint id | source, one request per call |
| --- | --- |
| `ycombinator--get-company` | `www.ycombinator.com/companies/<slug>` → `data-page` props |
| `ycombinator--get-partners` | `www.ycombinator.com/people` → `data-page` props |
| `ycombinator--get-person-detail` | `www.ycombinator.com/people/<slug>` → `data-page` props |
| `ycombinator--search-companies` | Algolia `YCCompany_production` |
| `ycombinator--search-founders` | Algolia `YCUsers_production` |
| `ycombinator--search-jobs` | `www.workatastartup.com/jobs/role/<role>` → `data-page` props |

Parameter names are the ones in `BRIEF.md`, unchanged. Responses are typed JSON;
raw HTML is never returned.

### Sources and policy

- `robots.txt` on `www.ycombinator.com` disallows `/companies?*`, so no filtered
  company page is scraped. Company profiles use `/companies/<slug>` (allowed) and
  search goes to the Algolia index instead, which is the free API the YC site
  itself calls.
- The Algolia key is a public search key published in the `/companies` and
  `/founders` pages. `lib.mjs` reads it from the page and re-reads it once if
  Algolia answers 401/403, because YC rotates it (the embedded keys currently
  expire in early 2027).
- `www.workatastartup.com/robots.txt` is `Disallow:` (everything allowed).
- One upstream request per handler call, descriptive User-Agent, and a 5-minute
  in-process cache keyed by URL so the smoke test and repeat callers do not
  re-fetch the 178 KB people page.

## What is missing versus the paid version

- **Funding and valuation data** — the paid `get_company` advertises funding
  information. No funding amount appears anywhere on a public YC company page, so
  it is not returned rather than guessed.
- **Stable image URLs** — YC's full-size logo, founder avatars and demo-day video
  URLs are signed S3 links that expire within an hour. `get_company` returns no
  `logo_url`, and its founder `avatar_url` plus the two video URLs are only good
  for that hour; nothing is keyed on them. `get_partners` photos and
  `get_person_detail` avatars come from the stable unsigned CDN.
- **Founder profile links** — `search_founders` omits `profile_url`:
  `/founders/<slug>` redirects to the homepage for roughly 1 in 15 founders, and
  checking each hit would break the one-request rule.
- **Deep pagination** — Algolia serves only the first 1000 matches. Companies past
  that window come back as an empty list; founders raise `invalid_input` with the
  maximum page, because reporting `total: 0` would misstate the directory.
- **Job search beyond role** — jobs can only be filtered by role category, one
  page of ~16–30 per role, no keyword search and no paging. `applyUrl` needs a YC
  login, so `url` points at the public listing page.
- **Partner coverage** — `/people` lists 112 people (current and retired partners
  plus staff) but only 20 have a profile page; the other 92 carry `slug: null` /
  `profile_url: null` in `get_partners` and cannot be looked up. Some reachable
  profiles are not in that list at all (`michael-seibel`), and YC leaves `role`
  empty upstream for a few of them, so `title` comes back `null` rather than
  reconstructed from prose.
- **Batch filters need the full name** — `batch: "Winter 2024"` matches;
  `"W24"` matches nothing. Company hits also report the full batch name, while
  founder hits report codes (`W09`).
- **Founder search is single-token** — the index returns nothing for multi-word
  queries such as `"garry tan"`; search `garry`. A partner slug with a space
  (`vivian-midha shen`) works through `get_person_detail`, since the handler
  re-encodes it as `%20`.
- **No write access, no saved searches, no contact details** — the paid listing
  does not offer these either; nothing is fabricated to look like it does.

## Layout

```
handler.mjs            PROVIDER / ENDPOINTS / HANDLERS, with an import-time row check
server.mjs             node:http, /health, /openapi.json, POST /v1/run
lib.mjs                fetch+cache, data-page parser, Algolia client, slug/parameter guards
endpoints/*.mjs        one module per handler: { row, handler }
test/smoke.mjs         live shape assertions, 8 requests over the origin (7 handler calls)
```
