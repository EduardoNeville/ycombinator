import { fetchDoc, pageProps, ToolError } from '../lib.mjs';

export const row = {
  id: 'ycombinator--get-partners',
  provider: 'ycombinator',
  name: 'List YC partners',
  description:
    'List every person on the YC people page (President & CEO, Partners, Founders and staff sections) with name, slug, title, section, short bio and photo URL. One request returns the complete list, no pagination.',
  price_micros: 0,
  category: 'lead-generation',
  tags: ['people-enrichment'],
  handler: 'ycombinator--get-partners',
  input: { type: 'object', additionalProperties: true, required: [], properties: {} },
};

const PHOTO_ORIGIN = 'https:';
const SITE = 'https://www.ycombinator.com';

const absPhoto = (photo) => {
  if (!photo) return null;
  return photo.startsWith('//') ? `${PHOTO_ORIGIN}${photo}` : photo;
};

// Sections are ordered as rendered; people in the retired/staff sections have no
// profile page, so slug/profile_url stay null instead of being invented.
export const handler = async () => {
  const doc = await fetchDoc(`${SITE}/people`);
  const sections = pageProps(doc.text).props?.sections;
  if (!Array.isArray(sections)) throw new ToolError('upstream_invalid', 'the people page had no sections');

  const partners = sections.flatMap((section) =>
    (section.people ?? []).map((person) => ({
      name: person.name ?? null,
      // Upstream hrefs are percent-encoded (/people/vivian-midha%20shen); the detail
      // handler takes the decoded slug and re-encodes it, so strip the %20 here.
      slug: person.url ? decodeURIComponent(person.url.split('/').pop()) : null,
      title: person.title ?? null,
      section: section.title ?? null,
      bio: person.bio ?? null,
      photo_url: absPhoto(person.photo),
      profile_url: person.url ? `${SITE}${person.url}` : null,
    })),
  );
  if (partners.length === 0) throw new ToolError('upstream_invalid', 'the people page listed nobody');

  return { total: partners.length, partners };
};
