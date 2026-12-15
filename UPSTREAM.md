# Y Combinator (`ycombinator`) — UPSTREAM — reverse-engineering brief (historical)

Generated 2026-12-14 from `~/projects/openoid/data/catalog.json` and
`data/harvest/details.jsonl`. Everything below was measured from this host; re-verify before trusting it.

## What the paid listing sells

Y Combinator directory data, including company profiles by batch, founder search, partner profiles and startup job listings.

- catalog: **6 endpoints**, `access: x402`, billed x402 on eip155:8453, eip155:143
- price range: 0.01 – 0.01 USD per call
- the marketplace documents it at `https://parse.bot/marketplace/ycombinator-com-api` — a generated scraper page, not an API

## The origin

- base URLs: `https://api.ycombinator.com`, `https://www.ycombinator.com`
- wall: none — plain JSON API

| url | measured 2026-12-14 | note |
|---|---|---|
| `https://api.ycombinator.com/v0.1/companies` | 200 application/json 31912B | { companies: [{ id, name, slug, website, ... }], page, perPage } — no key, no auth header |
| `https://www.ycombinator.com/robots.txt` | 200 text/plain | 4 disallows; /companies?* is disallowed for crawlers |

## What the workspace already verified

Nothing: this provider was not in the earlier research pass.

## The specification you must reproduce

### `ycombinator--~get_company`
- **Get YC company profile** — `GET /get_company`
- price: $0.0100 (fixed), category `company-enrichment`, tags `lead-generation`
- Retrieve full details for a YC company by its slug. Returns comprehensive company profile including founders with bios, social links, team size, description, and funding information. The slug is the URL-friendly company identifier (e.g. 'airbnb', 'coinbase').
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": false,
  "type": "object",
  "properties": {
   "slug": {
    "description": "Company slug identifier (e.g. 'airbnb', 'coinbase', 'stripe'). Obtainable from search_companies results.",
    "type": "string"
   }
  },
  "required": [
   "slug"
  ]
 }
}
```
### `ycombinator--~get_partners`
- **List YC partners** — `GET /get_partners`
- price: $0.0100 (fixed), category `lead-generation`, tags `people-enrichment`
- List all current YC Partners. Returns partner profiles with name, slug, title, short bio, and photo URLs. No pagination — returns the complete list in one call.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": true,
  "type": "object",
  "properties": {}
 }
}
```
### `ycombinator--~get_person_detail`
- **Get YC partner profile** — `GET /get_person_detail`
- price: $0.0100 (fixed), category `lead-generation`, tags `people-enrichment`
- Get a detailed profile for a YC partner by slug. Returns full biography, achievement stats, associated companies, blog posts, press articles, tweets, and videos. Only supports YC partner profiles (e.g. 'garry-tan', 'michael-seibel'); founder slugs will return not-found.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": false,
  "type": "object",
  "properties": {
   "slug": {
    "description": "YC partner slug (e.g. 'garry-tan', 'michael-seibel', 'jared-friedman'). Obtain from get_partners results.",
    "type": "string"
   }
  },
  "required": [
   "slug"
  ]
 }
}
```
### `ycombinator--~search_companies`
- **Search YC companies** — `GET /search_companies`
- price: $0.0100 (fixed), category `company-enrichment`, tags `lead-generation`
- Search and filter the YC company directory via Algolia. Returns paginated results with company metadata including name, batch, industry, team size, and hiring status. Supports faceted filtering by batch, industry, hiring status, and top-company designation. An empty query returns the full directory in default order.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": false,
  "type": "object",
  "properties": {
   "top_company": {
    "description": "Filter for YC top companies. Accepts 'true' or 'false'.",
    "type": "string"
   },
   "query": {
    "description": "Search keyword to match against company name, description, and tags.",
    "type": "string"
   },
   "batch": {
    "description": "Filter by YC batch name (e.g. 'Winter 2024', 'Summer 2023').",
    "type": "string"
   },
   "limit": {
    "description": "Number of results per page.",
    "type": "integer"
   },
   "industry": {
    "description": "Filter by industry (e.g. 'Fintech', 'B2B', 'Healthcare').",
    "type": "string"
   },
   "is_hiring": {
    "description": "Filter by hiring status. Accepts 'true' or 'false'.",
    "type": "string"
   },
   "page": {
    "description": "Page number (0-indexed).",
    "type": "integer"
   }
  }
 }
}
```
### `ycombinator--~search_founders`
- **Search YC founders** — `GET /search_founders`
- price: $0.0100 (fixed), category `lead-generation`, tags `people-enrichment`
- Search the YC founder directory via Algolia. Returns paginated results with founder metadata including name, current company, title, batches, and industries. An empty query returns the full founder index.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": false,
  "type": "object",
  "properties": {
   "query": {
    "description": "Search keyword for founder name or company.",
    "type": "string"
   },
   "limit": {
    "description": "Results per page.",
    "type": "integer"
   },
   "page": {
    "description": "Page number (0-indexed).",
    "type": "integer"
   }
  }
 }
}
```
### `ycombinator--~search_jobs`
- **Search YC startup jobs** — `GET /search_jobs`
- price: $0.0100 (fixed), category `data`, tags `jobs` `lead-generation`
- List job openings at YC companies from workatastartup.com, filtered by role category. Returns up to 30 jobs per call with title, salary range, location, and company info. Defaults to software-engineer when no role specified.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": false,
  "type": "object",
  "properties": {
   "role": {
    "description": "Role category filter. Accepted values: 'software-engineer', 'designer', 'recruiting', 'science', 'product', 'operations', 'sales', 'marketing', 'legal', 'finance'. Also accepts aliases: 'eng' or 'engineering' (maps to software-engineer), 'design' (maps to designer), 'ops' (maps to operations).",
    "type": "string"
   }
  }
 }
}
```
