// Live smoke test: `node test/smoke.mjs`.
// Eight upstream requests total: one per handler, plus the page each Algolia query
// reads its public key from. Asserts shapes and one known entity per group.
// Exits 0 with "<N> ok" as the last line, 1 with the failures.
import { PROVIDER, ENDPOINTS, HANDLERS } from '../handler.mjs';

let ok = 0;
const failures = [];

const check = (name, cond, detail) => {
  if (cond) {
    ok += 1;
    return;
  }
  failures.push(detail ? `${name} — ${detail}` : name);
  console.log(`FAIL ${name}${detail ? ` — ${detail}` : ''}`);
};

const str = (v) => typeof v === 'string' && v.trim() !== '';
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const arr = Array.isArray;

// One call per handler; a throw becomes a failed check, never a stack trace.
const call = async (id, input) => {
  const handler = HANDLERS[id];
  if (typeof handler !== 'function') {
    check(`${id} handler exists`, false, 'not a function');
    return null;
  }
  try {
    return await handler(input);
  } catch (err) {
    check(`${id} live call`, false, `${err.code ?? err.name}: ${err.message}`);
    return null;
  }
};

async function main() {
  check('provider id is ycombinator', PROVIDER.id === 'ycombinator', PROVIDER.id);
  check('six endpoints', ENDPOINTS.length === 6, `got ${ENDPOINTS.length}`);

  // Every catalog row must be free and dispatchable: /v1/run resolves ids through HANDLERS.
  for (const row of ENDPOINTS) {
    check(`${row.id}: price_micros is 0`, row.price_micros === 0, String(row.price_micros));
    check(`${row.id}: handler is a function`, typeof HANDLERS[row.handler] === 'function');
    check(`${row.id}: input schema is an object`, row.input?.type === 'object');
  }

  const company = await call('ycombinator--get-company', { slug: 'stripe' });
  if (company) {
    check('get_company: slug "stripe" is Stripe', company.name === 'Stripe', company.name);
    check('get_company: slug echoed', company.slug === 'stripe', company.slug);
    check('get_company: founders is a non-empty array', arr(company.founders) && company.founders.length > 0);
    check('get_company: founders have names', arr(company.founders) && company.founders.every((f) => str(f.name)));
    check('get_company: batch is a string', str(company.batch), company.batch);
    check('get_company: team_size is finite', num(company.team_size), String(company.team_size));
    check('get_company: tags are strings', arr(company.tags) && company.tags.every(str));
    check('get_company: ycdc_url points at the slug', company.ycdc_url === 'https://www.ycombinator.com/companies/stripe', company.ycdc_url);
  }

  const companies = await call('ycombinator--search-companies', { query: 'stripe', limit: 2 });
  if (companies) {
    check('search_companies: total is finite and > 0', num(companies.total) && companies.total > 0, String(companies.total));
    check('search_companies: limit is honoured', arr(companies.companies) && companies.companies.length === 2);
    check('search_companies: first hit is Stripe', companies.companies?.[0]?.name === 'Stripe', companies.companies?.[0]?.name);
    check('search_companies: every hit has a finite id', arr(companies.companies) && companies.companies.every((c) => num(c.id)));
    check('search_companies: every hit has a slug', arr(companies.companies) && companies.companies.every((c) => str(c.slug)));
    check(
      'search_companies: url is built from the slug',
      arr(companies.companies) && companies.companies.every((c) => c.url === `https://www.ycombinator.com/companies/${c.slug}`),
    );
    check('search_companies: industries is an array', arr(companies.companies) && companies.companies.every((c) => arr(c.industries)));
  }

  const partners = await call('ycombinator--get-partners', {});
  if (partners) {
    check('get_partners: total equals the list length', partners.total === partners.partners?.length, `${partners.total} vs ${partners.partners?.length}`);
    check('get_partners: Garry Tan is listed', arr(partners.partners) && partners.partners.some((p) => p.name === 'Garry Tan'));
    check('get_partners: every row has a name', arr(partners.partners) && partners.partners.every((p) => str(p.name)));
    check('get_partners: profile urls are absolute or null', arr(partners.partners) && partners.partners.every((p) => p.profile_url === null || p.profile_url.startsWith('https://')));
    check('get_partners: photo urls are absolute or null', arr(partners.partners) && partners.partners.every((p) => p.photo_url === null || p.photo_url.startsWith('https://')));
    // Every listed slug must be one get_person_detail accepts, or the documented
    // "obtain the slug from get_partners" round trip breaks (e.g. "vivian-midha shen").
    check('get_partners: slugs are addressable', arr(partners.partners) && partners.partners.every((p) => p.slug === null || /^[a-z0-9][a-z0-9 -]*$/.test(p.slug)));
  }

  const person = await call('ycombinator--get-person-detail', { slug: 'garry-tan' });
  if (person) {
    check('get_person_detail: garry-tan is Garry Tan', person.name === 'Garry Tan', person.name);
    check('get_person_detail: slug echoed', person.slug === 'garry-tan', person.slug);
    check('get_person_detail: bio is a string', str(person.bio));
    check('get_person_detail: companies have names', arr(person.companies) && person.companies.length > 0 && person.companies.every((c) => str(c.name)));
    check('get_person_detail: profile_url matches the slug', person.profile_url === 'https://www.ycombinator.com/people/garry-tan', person.profile_url);
    check(
      'get_person_detail: list fields are arrays',
      ['stats', 'founder_quotes', 'posts', 'articles', 'tweets', 'videos', 'library_articles'].every((k) => arr(person[k])),
    );
    check('get_person_detail: social is an object', person.social && typeof person.social === 'object' && !Array.isArray(person.social));
  }

  const founders = await call('ycombinator--search-founders', { query: 'Blecharczyk' });
  if (founders) {
    check('search_founders: total is finite and > 0', num(founders.total) && founders.total > 0, String(founders.total));
    check('search_founders: Nathan Blecharczyk of Airbnb', founders.founders?.[0]?.name === 'Nathan Blecharczyk' && founders.founders?.[0]?.company === 'Airbnb', JSON.stringify(founders.founders?.[0]));
    check('search_founders: every hit has a finite id', arr(founders.founders) && founders.founders.every((f) => num(f.id)));
    check('search_founders: every hit has a company slug', arr(founders.founders) && founders.founders.every((f) => str(f.company_slug)));
    check('search_founders: every hit has a batches array', arr(founders.founders) && founders.founders.every((f) => arr(f.batches)));
  }

  const jobs = await call('ycombinator--search-jobs', { role: 'software-engineer' });
  if (jobs) {
    check('search_jobs: role echoed', jobs.role === 'software-engineer', jobs.role);
    check('search_jobs: total is finite and > 0', num(jobs.total) && jobs.total > 0, String(jobs.total));
    check('search_jobs: jobs is a non-empty array', arr(jobs.jobs) && jobs.jobs.length > 0);
    check('search_jobs: at most 30 jobs', arr(jobs.jobs) && jobs.jobs.length <= 30, String(jobs.jobs?.length));
    check(
      'search_jobs: every job has id, title, url and a company name',
      arr(jobs.jobs) && jobs.jobs.every((j) => num(j.id) && str(j.title) && str(j.url) && str(j.company?.name)),
    );
    check('search_jobs: job urls point at workatastartup', arr(jobs.jobs) && jobs.jobs.every((j) => j.url === `https://www.workatastartup.com/jobs/${j.id}`));
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed:`);
    for (const f of failures) console.error(`- ${f}`);
    process.exit(1);
  }
  console.log(`${ok} ok`);
}

main().catch((err) => {
  console.error(`smoke test crashed: ${err?.name}: ${err?.message}`);
  process.exit(1);
});
