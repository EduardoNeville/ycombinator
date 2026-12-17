# ycombinator

Free stand-in for the paid `ycombinator` API listing in the Openoid catalog
(listed at $0.01/call, x402): same endpoints and parameter names, no key, no
account, no payment. Sources are the public Y Combinator directory pages and the
Algolia search index those pages publish. See [`BRIEF.md`](BRIEF.md) for the
canonical endpoint list, agent metadata and hosting contract,
[`UPSTREAM.md`](UPSTREAM.md) for the historical reverse-engineering brief, and
[`AGENTS.md`](AGENTS.md) for editing rules.

## Run it

```sh
node server.mjs            # PORT env (default 8080; PORT=0 binds an ephemeral port), HOST env (default 0.0.0.0)
node test/unit.mjs         # offline, stubs fetch, prints "unit ok"
node test/contract.mjs     # offline HTTP contract, exits 0 and prints "contract ok"
node test/smoke.mjs        # live, exits 0 and prints "59 ok"
```

```sh
curl -s -X POST localhost:8080/v1/run -H 'content-type: application/json' \
  -d '{"endpoint":"ycombinator--search-companies","input":{"batch":"Winter 2024","industry":"Fintech","limit":3}}'
```

`POST /v1/run` answers `{ ok: true, endpoint, data }` or
`{ ok: false, error: { code, message } }` with `400 invalid_input`, `404
not_found`, `502 upstream_error|upstream_invalid`, `504 timeout`. Every response is
JSON with `cache-control: no-store` and a 64 KiB request body cap. The server and
the gateway both accept the raw repo id `ycombinator--search-companies`; the
gateway canonical form is `ycombinator--search_companies`.

`handler.mjs` exports `PROVIDER`, `ENDPOINTS`, `HANDLERS`; each handler lives in
`endpoints/<id>.mjs` and imports the shared helpers in `lib.mjs` (fetch with byte
cap, single-flight 5-minute LRU cache capped at 16 entries, `data-page` props
parser, Algolia client with one 20 s overall timeout budget). Node 22 built-ins
only, no dependencies; responses are typed JSON, never raw HTML.

## Sources and policy

- `robots.txt` on `www.ycombinator.com` disallows `/companies?*`, so filtered
  company pages are not scraped; profiles use `/companies/<slug>` (allowed) and
  search uses the Algolia index the site itself calls. `www.workatastartup.com`
  allows everything.
- The Algolia key is the public search key published in the `/companies` and
  `/founders` pages; `lib.mjs` reads it from the page and re-reads it fresh from
  the network once on 401/403 because YC rotates it (embedded keys expire in
  early 2027).
- One upstream request per handler call, descriptive User-Agent, and a 5-minute
  LRU in-process cache (capped at 16, single-flight per URL).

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
