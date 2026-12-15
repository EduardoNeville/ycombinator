// Free stand-in for the paid `ycombinator` listing: six typed handlers over
// YC's public directory pages and the Algolia index those pages publish.
import { row as getCompanyRow, handler as getCompany } from './endpoints/get-company.mjs';
import { row as getPartnersRow, handler as getPartners } from './endpoints/get-partners.mjs';
import { row as getPersonDetailRow, handler as getPersonDetail } from './endpoints/get-person-detail.mjs';
import { row as searchCompaniesRow, handler as searchCompanies } from './endpoints/search-companies.mjs';
import { row as searchFoundersRow, handler as searchFounders } from './endpoints/search-founders.mjs';
import { row as searchJobsRow, handler as searchJobs } from './endpoints/search-jobs.mjs';

export const PROVIDER = {
  id: 'ycombinator',
  name: 'Y Combinator',
  description:
    'Public YC directory data: company pages, the Algolia company and founder indexes those pages publish, the people (partner) pages, and workatastartup.com job listings. No key, no account.',
  url: 'https://www.ycombinator.com',
  docs_url: 'https://www.ycombinator.com/companies',
};

// Catalog order from BRIEF.md, not alphabetical: it is the order the paid listing publishes.
export const ENDPOINTS = [
  getCompanyRow,
  getPartnersRow,
  getPersonDetailRow,
  searchCompaniesRow,
  searchFoundersRow,
  searchJobsRow,
];

// /v1/run resolves an endpoint id straight through this map, so a row whose
// handler id drifts from its id would 404 on a listed endpoint.
export const HANDLERS = {
  [getCompanyRow.handler]: getCompany,
  [getPartnersRow.handler]: getPartners,
  [getPersonDetailRow.handler]: getPersonDetail,
  [searchCompaniesRow.handler]: searchCompanies,
  [searchFoundersRow.handler]: searchFounders,
  [searchJobsRow.handler]: searchJobs,
};

const TEXT_FIELDS = ['id', 'provider', 'name', 'description', 'category', 'handler'];
for (const row of ENDPOINTS) {
  for (const field of TEXT_FIELDS) {
    if (typeof row[field] !== 'string' || row[field] === '') {
      throw new Error(`endpoint row ${row.id ?? '(no id)'} has no ${field}`);
    }
  }
  if (row.provider !== PROVIDER.id) throw new Error(`${row.id}: provider must be ${PROVIDER.id}`);
  if (row.price_micros !== 0) throw new Error(`${row.id}: price_micros must be 0, this stand-in is free`);
  if (!Array.isArray(row.tags) || row.tags.length === 0) throw new Error(`${row.id}: tags must be a non-empty array`);
  if (row.input?.type !== 'object' || typeof row.input.properties !== 'object') {
    throw new Error(`${row.id}: input must be an object schema with properties`);
  }
  if (row.handler !== row.id) throw new Error(`${row.id}: handler id must match the endpoint id`);
  if (typeof HANDLERS[row.handler] !== 'function') throw new Error(`${row.id}: no handler function`);
}
