import { fetchDoc, pageProps, safeSlug, ToolError } from '../lib.mjs';

export const row = {
  id: 'ycombinator--get-person-detail',
  provider: 'ycombinator',
  name: 'Get YC partner profile',
  description:
    'Detailed profile of one YC partner by slug: full biography, title, quote, founder quotes, social handles, achievement stats, associated companies, blog posts, press articles, tweets, videos and YC Library articles. Founder and staff slugs return not-found.',
  price_micros: 0,
  category: 'lead-generation',
  tags: ['people-enrichment'],
  handler: 'ycombinator--get-person-detail',
  input: {
    type: 'object',
    additionalProperties: false,
    required: ['slug'],
    properties: {
      slug: {
        description:
          "YC partner slug (e.g. 'garry-tan', 'michael-seibel', 'jared-friedman'). Obtain from get_partners results.",
        type: 'string',
      },
    },
  },
};

const SITE = 'https://www.ycombinator.com';
const MAX_ITEMS = 20;

const head = (list) => (Array.isArray(list) ? list.slice(0, MAX_ITEMS) : []);

const handle = (value) => {
  const s = String(value ?? '').trim().replace(/^@/, '');
  return s || null;
};

const social = (partner) => {
  const twitter = handle(partner.twitter_handle);
  const linkedin = handle(partner.linkedin_handle);
  const instagram = handle(partner.instagram_handle);
  const threads = handle(partner.threads_handle);
  const blog = String(partner.blog ?? '').trim();
  return {
    twitter: twitter && `https://x.com/${twitter}`,
    linkedin: linkedin && `https://www.linkedin.com/in/${linkedin}`,
    instagram: instagram && `https://www.instagram.com/${instagram}`,
    threads: threads && `https://www.threads.net/@${threads}`,
    blog: /^https?:\/\//.test(blog) ? blog : null,
  };
};

const companySlug = (company) => (company.company_url ? company.company_url.split('/').pop() : null);

export const handler = async (input) => {
  const slug = safeSlug(input?.slug, 'slug');
  const page = pageProps((await fetchDoc(`${SITE}/people/${encodeURIComponent(slug)}`)).text);
  // Founder and staff people have no /people page, and reach here as a non-PartnerPage render.
  if (page.component !== 'PartnerPage') throw new ToolError('not_found', 'no YC partner profile for that slug');

  const partner = page.props?.partner ?? {};
  return {
    slug: partner.slug ?? slug,
    name: partner.name ?? null,
    title: page.props?.role ?? null,
    bio: partner.bio ?? null,
    avatar_url: page.props?.portraitUrl ?? partner.avatar_thumb ?? null,
    quote: String(partner.quote ?? '').trim() || null,
    founder_quotes: head(partner.founder_quotes).map((q) => ({
      text: q.text ?? null,
      attribution: q.attribution ?? null,
      source_url: q.source_url ?? null,
    })),
    social: social(partner),
    stats: head(partner.stats).filter((s) => typeof s === 'string'),
    companies: head(partner.companies).map((c) => ({ name: c.name ?? null, slug: companySlug(c) })),
    posts: head(partner.posts).map((p) => ({ title: p.title ?? null, url: p.url ?? null })),
    articles: head(partner.articles).map((a) => ({
      title: a.title ?? null,
      url: a.url ?? null,
      publisher: a.publisher ?? null,
    })),
    tweets: head(partner.tweets).map((t) => ({ url: t.url ?? null, date: t.date ?? null, text: t.text ?? null })),
    videos: head(partner.videos).map((v) => ({ title: v.title ?? null, url: v.url ?? null })),
    library_articles: head(partner.library_articles).map((a) => ({
      id: a.id ?? null,
      slug: a.slug ?? null,
      title: a.title ?? null,
      url: a.slug ? `${SITE}/library/${a.slug}` : null,
    })),
    profile_url: `${SITE}/people/${encodeURIComponent(slug)}`,
  };
};
