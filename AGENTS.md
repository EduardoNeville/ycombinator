# AGENTS.md — editing this hosted server

This repo is a **hosted free server** behind the Openoid gateway
(`https://gateway.openoid.eduardoneville.com`), not a from-scratch build
project. Facts live in `BRIEF.md` (hosting contract, canonical ids, runtime),
`UPSTREAM.md` (historical reverse-engineering brief for the paid listing), and
`README.md` (how to run, measured gaps).

## Commands

```sh
node --check handler.mjs server.mjs lib.mjs endpoints/*.mjs
node test/unit.mjs                           # offline transport unit test; prints "unit ok"
node test/contract.mjs                       # offline HTTP contract; exits 0, prints "contract ok"
node test/smoke.mjs                          # live upstream; exits 0, prints "59 ok"
PORT=18082 HOST=127.0.0.1 node server.mjs    # local contract check
```

Contract check: `GET /health` reports `provider: "ycombinator"`, `endpoints: 6`;
`GET /openapi.json` has 6 `components.schemas`; `POST /v1/run` with
`{"endpoint":"ycombinator--search-companies","input":{"query":"stripe","limit":1}}`
returns `companies[0].name === "Stripe"`.

## Never change

- Endpoint ids (`ycombinator--get-company`, `ycombinator--search-companies`, …) and
  `PROVIDER.id` (`ycombinator`). The gateway canonicalises hyphens to underscores
  (`ycombinator--search_companies`); renaming breaks the catalog and `/v1/run` mapping.
- Input field names in each endpoint's `input` schema (`slug`, `query`, `limit`,
  `page`, `batch`, `industry`, `top_company`, `is_hiring`, `role`); the gateway
  validates against them.
- The response envelope: `{ ok: true, endpoint, data }` /
  `{ ok: false, error: { code, message } }`, and the status map in `server.mjs`
  (`invalid_input` 400, `not_found` 404, `upstream_error`/`upstream_invalid` 502,
  `timeout` 504).
- The free, keyless, no-dependency contract: Node 22+ built-ins only, no `npm`
  packages, no credentials, no proxies, CAPTCHA solving or robots bypassing.
- Existing error codes and their HTTP statuses.

## Rules

- Keep one upstream request per handler call (only exception: one key re-read and
  re-query on Algolia `401`/`403`).
- Keep `HANDLERS` keys equal to `ENDPOINTS[].id`, `price_micros: 0`, and each input
  schema in sync with what the handler actually validates.
- Respect robots: do not scrape `/companies?*`; search through the Algolia index;
  keep the bounded 5-minute cache.
- Return typed data, never raw HTML; drop unverifiable fields instead of guessing.

## Done

`node --check` passes, `node test/contract.mjs` prints `contract ok`, `node test/smoke.mjs` exits 0,
the live contract check passes, and the change is one clean commit on `master`.
