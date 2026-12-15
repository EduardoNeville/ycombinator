import { algolia, int, ToolError } from '../lib.mjs';

const ID = 'ycombinator--search-founders';

export const row = {
  id: ID,
  provider: 'ycombinator',
  name: 'Search YC founders',
  description:
    'Search the Y Combinator founder directory (~14,000 public founders) through the same Algolia index ycombinator.com/founders uses. Returns paginated founder records with name, current title and company, batches, industries and region.',
  price_micros: 0,
  category: 'lead-generation',
  tags: ['people-enrichment'],
  handler: ID,
  input: {
    type: 'object',
    additionalProperties: false,
    required: [],
    properties: {
      query: { description: 'Search keyword for founder name or company.', type: 'string' },
      limit: { description: 'Results per page.', type: 'integer' },
      page: { description: 'Page number (0-indexed).', type: 'integer' },
    },
  },
};

export const handler = async (input = {}) => {
  const q = input?.query;
  if (q !== undefined && q !== null && typeof q !== 'string') {
    throw new ToolError('invalid_input', 'query must be a string');
  }
  const limit = int(input?.limit, 20, 1, 100);
  const page = int(input?.page, 0, 0, 1000);

  const res = await algolia('YCUsers_production', { query: String(q ?? '').trim(), hitsPerPage: limit, page });
  if (!Array.isArray(res?.hits)) throw new ToolError('upstream_invalid', 'Algolia returned no hits array');
  // Algolia serves only the first 1000 matches; past that it answers 0 hits with an explanatory message.
  // Erroring beats returning total: 0, which would misreport the directory size.
  if (res.hits.length === 0 && res.message) {
    throw new ToolError('invalid_input', 'page is past the 1000-result window this source exposes; use an earlier page or a narrower query', {
      maxPage: Math.max(0, Math.ceil(1000 / limit) - 1),
    });
  }

  return {
    total: res.nbHits ?? 0,
    page: res.page ?? page,
    limit,
    // No profile_url: /founders/<url_slug> 302s to the homepage for founders without a public
    // profile page (~1 in 15 sampled), and checking per hit would break the one-request rule.
    founders: res.hits.map((h) => ({
      id: h.id ?? null,
      name: [h.first_name, h.last_name].filter(Boolean).join(' '),
      slug: h.url_slug ?? null,
      hnid: h.hnid ?? null,
      title: h.current_title ?? null,
      company: h.current_company ?? null,
      company_slug: h.company_slug ?? null,
      batches: h.batches ?? [],
      industries: h.yc_parent_industries ?? [],
      subindustries: h.yc_subindustries ?? [],
      region: h.current_region ?? null,
      top_company: h.top_company ?? false,
      avatar_url: h.avatar_thumb ?? null,
    })),
  };
};
