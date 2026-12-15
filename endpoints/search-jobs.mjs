import { ToolError, fetchDoc, pageProps } from '../lib.mjs';

// workatastartup.com silently falls back to "eng" for unknown role slugs, so the
// alias table is resolved here before the single upstream request.
const ROLE_BY_INPUT = {
  'software-engineer': 'software-engineer',
  eng: 'software-engineer',
  engineering: 'software-engineer',
  designer: 'designer',
  design: 'designer',
  product: 'product',
  recruiting: 'recruiting',
  science: 'science',
  operations: 'operations',
  ops: 'operations',
  sales: 'sales',
  marketing: 'marketing',
  legal: 'legal',
  finance: 'finance',
};

const canonicalRole = (value) => {
  if (value === undefined || value === null || value === '') return 'software-engineer';
  const key = String(value).trim().toLowerCase();
  // Object.hasOwn keeps inherited keys like "constructor" from passing as roles.
  if (!Object.hasOwn(ROLE_BY_INPUT, key)) {
    throw new ToolError('invalid_input', `role must be one of ${Object.keys(ROLE_BY_INPUT).join(', ')}`);
  }
  return ROLE_BY_INPUT[key];
};

const str = (value) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

const compactJob = (job) => ({
  id: job.id,
  title: str(job.title),
  type: str(job.jobType),
  location: str(job.location),
  role_type: str(job.roleType),
  salary: str(job.salary),
  // Public listing page (apply itself goes through a YC login via applyUrl).
  url: `https://www.workatastartup.com/jobs/${job.id}`,
  company: {
    name: str(job.companyName),
    slug: str(job.companySlug),
    batch: str(job.companyBatch),
    one_liner: str(job.companyOneLiner),
  },
});

export const row = {
  id: 'ycombinator--search-jobs',
  provider: 'ycombinator',
  name: 'Search YC startup jobs',
  description: 'List job openings at YC-backed companies from workatastartup.com, filtered by role category. Returns up to 30 jobs with title, salary range, location, and company details.',
  price_micros: 0,
  category: 'data',
  tags: ['jobs', 'lead-generation'],
  handler: 'ycombinator--search-jobs',
  input: {
    type: 'object',
    additionalProperties: false,
    required: [],
    properties: {
      role: {
        type: 'string',
        description: "Role category filter. Accepted values: 'software-engineer', 'designer', 'recruiting', 'science', 'product', 'operations', 'sales', 'marketing', 'legal', 'finance'. Also accepts aliases: 'eng' or 'engineering' (maps to software-engineer), 'design' (maps to designer), 'ops' (maps to operations).",
      },
    },
  },
};

export const handler = async (input) => {
  const role = canonicalRole(input?.role);
  const doc = await fetchDoc(`https://www.workatastartup.com/jobs/role/${role}`);
  const page = pageProps(doc.text);
  if (page?.component !== 'jobs/public/pages/JobsV2Page' || !Array.isArray(page.props?.jobs)) {
    throw new ToolError('upstream_invalid', 'jobs page did not include a job list');
  }
  const total = Number.isFinite(page.props.totalJobsCount) ? page.props.totalJobsCount : null;
  return { role, total, jobs: page.props.jobs.slice(0, 30).map(compactJob) };
};
