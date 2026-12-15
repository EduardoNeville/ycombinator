// YC company directory search over the public Algolia index that backs ycombinator.com/companies.
import { algolia, int, boolish } from '../lib.mjs';

const text = (v) => String(v ?? '').trim();

export const row = {
  id: 'ycombinator--search-companies',
  provider: 'ycombinator',
  name: 'Search YC companies',
  description:
    'Search and filter the YC company directory. Returns paginated results with company metadata including name, batch, industry, team size and hiring status. An empty query returns the full directory in default order.',
  price_micros: 0,
  category: 'company-enrichment',
  tags: ['lead-generation'],
  handler: 'ycombinator--search-companies',
  input: {
    type: 'object',
    additionalProperties: false,
    required: [],
    properties: {
      top_company: {
        description: "Filter for YC top companies. Accepts 'true' or 'false'.",
        type: 'string',
      },
      query: {
        description: 'Search keyword to match against company name, description, and tags.',
        type: 'string',
      },
      batch: {
        description: "Filter by YC batch name (e.g. 'Winter 2024', 'Summer 2023').",
        type: 'string',
      },
      limit: {
        description: 'Number of results per page.',
        type: 'integer',
      },
      industry: {
        description: "Filter by industry (e.g. 'Fintech', 'B2B', 'Healthcare').",
        type: 'string',
      },
      is_hiring: {
        description: "Filter by hiring status. Accepts 'true' or 'false'.",
        type: 'string',
      },
      page: {
        description: 'Page number (0-indexed).',
        type: 'integer',
      },
    },
  },
};

export const handler = async (input = {}) => {
  const limit = int(input.limit, 20, 1, 100);
  const page = int(input.page, 0, 0, 1000);

  // Facet names differ from the argument names: batch -> "batch", industry -> "industries".
  const facetFilters = [];
  const batch = text(input.batch);
  if (batch) facetFilters.push(`batch:${batch}`);
  const industry = text(input.industry);
  if (industry) facetFilters.push(`industries:${industry}`);
  const topCompany = boolish(input.top_company);
  if (topCompany !== undefined) facetFilters.push(`top_company:${topCompany}`);
  const isHiring = boolish(input.is_hiring);
  if (isHiring !== undefined) facetFilters.push(`isHiring:${isHiring}`);

  const res = await algolia('YCCompany_production', {
    query: text(input.query),
    hitsPerPage: limit,
    page,
    facetFilters,
  });
  const hits = Array.isArray(res?.hits) ? res.hits : [];

  return {
    total: Number(res?.nbHits ?? 0),
    page: Number(res?.page ?? page),
    limit,
    companies: hits.map((h) => ({
      id: h.id,
      name: h.name,
      slug: h.slug,
      batch: h.batch,
      one_liner: h.one_liner,
      long_description: h.long_description,
      industry: h.industry,
      industries: h.industries ?? [],
      team_size: h.team_size,
      location: h.all_locations,
      website: h.website,
      top_company: h.top_company,
      is_hiring: h.isHiring,
      status: h.status,
      launched_at: h.launched_at,
      ...(h.slug ? { url: `https://www.ycombinator.com/companies/${h.slug}` } : {}),
    })),
  };
};
