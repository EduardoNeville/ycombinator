// Shared helpers for the ycombinator free stand-in. Node 22 built-ins only.
// Every remote host below is fixed, so there is no SSRF surface: user input
// only ever becomes a path segment that safeSlug() has already constrained.

export class ToolError extends Error {
  constructor(code, message, details) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

const UA = 'OpenoidBot/0.1 (+https://openoid.eduardoneville.com; free ycombinator stand-in)';
const MAX_BYTES = 4_000_000;
const TTL_MS = 5 * 60_000;
const CACHE_MAX = 16;
const cache = new Map();
const inFlight = new Map();

// The gateway cuts a call at 25 s, so every Algolia request shares one 20 s deadline.
const timeoutError = () => new ToolError('timeout', 'upstream request budget exhausted');
const budgetLeft = (deadline, cap) => {
  const left = deadline - Date.now();
  if (left <= 0) throw timeoutError();
  return Math.min(cap, left);
};

const cacheGet = (url) => {
  const hit = cache.get(url);
  if (!hit) return null;
  if (Date.now() - hit.at >= TTL_MS) {
    cache.delete(url);
    return null;
  }
  // Re-insert so Map order is LRU order.
  cache.delete(url);
  cache.set(url, hit);
  return hit.doc;
};

const cacheSet = (url, doc) => {
  cache.delete(url);
  cache.set(url, { at: Date.now(), doc });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
};

// One partner slug really is "vivian-midha shen" (upstream url is %20-encoded), so a
// single space is allowed and callers percent-encode it when building the path.
export const safeSlug = (value, label = 'slug') => {
  const s = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!/^[a-z0-9][a-z0-9 -]{0,99}$/i.test(s)) {
    throw new ToolError('invalid_input', `${label} must be a slug like "airbnb" (letters, digits, dashes)`);
  }
  return s.toLowerCase();
};

// One request per handler call is the rule; a short LRU cache keeps the smoke
// test and repeat callers from re-fetching the same 178 KB partner page.
// `fresh` skips the cache read and in-flight join (used to re-read a rotated
// Algolia key) and still stores the new doc. `deadline` (epoch ms) caps timeoutMs.
export async function fetchDoc(url, { accept = 'text/html', timeoutMs = 20_000, maxBytes = MAX_BYTES, fresh = false, deadline } = {}) {
  if (!fresh) {
    const hit = cacheGet(url);
    if (hit) return hit;
    const pending = inFlight.get(url);
    if (pending) return pending;
  }
  const ms = deadline === undefined ? timeoutMs : budgetLeft(deadline, timeoutMs);
  const request = (async () => {
    const res = await fetch(url, {
      headers: { 'user-agent': UA, accept, 'accept-language': 'en' },
      signal: AbortSignal.timeout(ms),
      redirect: 'follow',
    });
    if (!res.ok) {
      throw new ToolError(res.status === 404 ? 'not_found' : 'upstream_error', `upstream responded ${res.status}`, { status: res.status, url });
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const doc = { finalUrl: res.url || url, status: res.status, text: buf.subarray(0, maxBytes).toString('utf8'), truncated: buf.length > maxBytes, bytes: buf.length };
    cacheSet(url, doc);
    return doc;
  })();
  if (fresh) return request;
  inFlight.set(url, request);
  try {
    return await request;
  } finally {
    inFlight.delete(url);
  }
}

export async function fetchJson(url, accept = 'application/json', opts = {}) {
  const doc = await fetchDoc(url, { ...opts, accept });
  try {
    return JSON.parse(doc.text);
  } catch {
    throw new ToolError('upstream_invalid', 'upstream returned a non-JSON body');
  }
}

const unescapeHtml = (s) => s
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#x27;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// ycombinator.com ships every page's props as escaped JSON in <div data-page="...">.
export function pageProps(html) {
  const at = html.indexOf('data-page="');
  if (at < 0) throw new ToolError('upstream_invalid', 'page had no data-page props');
  const start = at + 'data-page="'.length;
  const end = html.indexOf('"', start);
  if (end < 0) throw new ToolError('upstream_invalid', 'unterminated data-page props');
  try {
    return JSON.parse(unescapeHtml(html.slice(start, end)));
  } catch {
    throw new ToolError('upstream_invalid', 'data-page props were not valid JSON');
  }
}

// The Algolia search key is published inside the YC directory pages and rotates,
// so it is read from the page (and re-read on 401/403) instead of pinned here.
export const ALGOLIA_APP = '45BWZJ1SGC';
const KEY_SOURCE = {
  YCCompany_production: 'https://www.ycombinator.com/companies',
  YCCompany_By_Launch_Date_production: 'https://www.ycombinator.com/companies',
  YCUsers_production: 'https://www.ycombinator.com/founders',
};
const keys = new Map();

export async function algoliaKey(index, fresh = false, deadline) {
  if (!fresh && keys.has(index)) return keys.get(index);
  const source = KEY_SOURCE[index];
  if (!source) throw new ToolError('invalid_input', `unknown index ${index}`);
  const html = (await fetchDoc(source, { fresh, deadline })).text;
  const m = html.match(/AlgoliaOpts = (\{[^}]*\})/);
  if (!m) throw new ToolError('upstream_invalid', 'could not find the public Algolia key on the YC page');
  const key = JSON.parse(m[1]).key;
  if (!key) throw new ToolError('upstream_invalid', 'YC page advertised an empty Algolia key');
  keys.set(index, key);
  return key;
}

const ALGOLIA_BUDGET_MS = 20_000;

export async function algolia(index, body) {
  const deadline = Date.now() + ALGOLIA_BUDGET_MS;
  for (const fresh of [false, true]) {
    const key = await algoliaKey(index, fresh, deadline);
    const res = await fetch(`https://${ALGOLIA_APP}-dsn.algolia.net/1/indexes/${index}/query`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-algolia-application-id': ALGOLIA_APP, 'x-algolia-api-key': key, 'user-agent': UA },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(budgetLeft(deadline, 15_000)),
    });
    if (res.ok) return res.json();
    // A rotated key is the one failure worth a second attempt.
    if ((res.status === 401 || res.status === 403) && !fresh) continue;
    throw new ToolError('upstream_error', `Algolia responded ${res.status}`, { status: res.status });
  }
  throw new ToolError('upstream_error', 'Algolia rejected the published key');
}

export const int = (value, fallback, min, max) => {
  const n = Number(value);
  if (value === undefined || value === null || value === '' || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
};

export const boolish = (value) => {
  if (value === undefined || value === null || value === '') return undefined;
  const s = String(value).toLowerCase();
  if (s === 'true' || s === '1' || s === 'yes') return true;
  if (s === 'false' || s === '0' || s === 'no') return false;
  throw new ToolError('invalid_input', 'expected "true" or "false"');
};
