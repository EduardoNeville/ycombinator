// Full Y Combinator company profile, read from the public company page's data-page props.
import { ToolError, safeSlug, fetchDoc, pageProps } from '../lib.mjs';

// Drop null/empty fields so callers never have to distinguish "missing" from "blank".
const compact = (obj) =>
  Object.fromEntries(
    Object.entries(obj).filter(([, v]) => {
      if (v === null || v === undefined || v === '') return false;
      if (Array.isArray(v)) return v.length > 0;
      if (typeof v === 'object') return Object.keys(v).length > 0;
      return true;
    }),
  );

export const row = {
  id: 'ycombinator--get-company',
  provider: 'ycombinator',
  name: 'Get YC company profile',
  description:
    'Retrieve full details for a YC company by its slug. Returns the company profile including founders with bios, social links, team size, batch, description and YC video URLs.',
  price_micros: 0,
  category: 'company-enrichment',
  tags: ['lead-generation'],
  handler: 'ycombinator--get-company',
  input: {
    type: 'object',
    additionalProperties: false,
    required: ['slug'],
    properties: {
      slug: {
        description:
          "Company slug identifier (e.g. 'airbnb', 'coinbase', 'stripe'). Obtainable from search_companies results.",
        type: 'string',
      },
    },
  },
};

export const handler = async (input = {}) => {
  const slug = safeSlug(input.slug);
  const doc = await fetchDoc(`https://www.ycombinator.com/companies/${encodeURIComponent(slug)}`);
  const company = pageProps(doc.text)?.props?.company;
  if (!company) throw new ToolError('upstream_invalid', 'company page had no company props');

  const partner = company.primary_group_partner;
  // Founder avatars and the two video URLs are signed S3 links (60s-1h); slug/ycdc_url are
  // the stable identifiers, so company.logo_url (same expiry) is deliberately not returned.
  const founders = (company.founders ?? []).map((f) =>
    compact({
      name: f.full_name,
      title: f.title,
      bio: f.founder_bio,
      avatar_url: f.avatar_thumb_url,
      active: f.is_active,
    }),
  );

  return compact({
    slug: company.slug ?? slug,
    name: company.name,
    batch: company.batch,
    batch_name: company.batch_name,
    one_liner: company.one_liner,
    long_description: company.long_description,
    website: company.website,
    team_size: company.team_size,
    location: company.location,
    city: company.city,
    country: company.country,
    year_founded: company.year_founded,
    status: company.ycdc_status,
    tags: company.tags,
    links: compact({
      linkedin: company.linkedin_url,
      twitter: company.twitter_url,
      facebook: company.fb_url,
      crunchbase: company.cb_url,
      github: company.github_url,
    }),
    founders,
    primary_group_partner: partner ? compact({ name: partner.full_name, url: partner.url }) : null,
    dday_video_url: company.dday_video_url,
    app_video_url: company.app_video_url,
    ycdc_url: company.ycdc_url,
  });
};
