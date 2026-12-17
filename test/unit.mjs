// Offline unit test for lib.mjs transport hardening: `node test/unit.mjs`.
// Stubs globalThis.fetch, Date.now and AbortSignal.timeout; no network. Prints "unit ok".
import assert from 'node:assert/strict';
import { ToolError, fetchDoc, algolia } from '../lib.mjs';

const TTL_MS = 5 * 60_000;
const realFetch = globalThis.fetch;
const realDateNow = Date.now;
const realSignalTimeout = AbortSignal.timeout;

let now = 1_000_000;
Date.now = () => now;

const fetchCalls = [];
let fetchImpl = null;
globalThis.fetch = (url, init) => {
  fetchCalls.push(String(url));
  return fetchImpl(String(url), init);
};

const calls = () => fetchCalls.length;
const reset = () => {
  fetchCalls.length = 0;
  fetchImpl = null;
};

const pageHtml = (key) => `<script>window.AlgoliaOpts = {"key":"${key}"}</script>`;

const response = (body, { status = 200, url } = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  url,
  json: async () => JSON.parse(body),
  arrayBuffer: async () => Buffer.from(body),
});

async function main() {
  // single-flight: two concurrent fetches of one URL share one request and one doc.
  {
    reset();
    let fetches = 0;
    fetchImpl = async (url) => {
      fetches += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return response('coalesced', { url });
    };
    const url = 'https://cache.test/single-flight';
    const [a, b] = await Promise.all([fetchDoc(url), fetchDoc(url)]);
    assert.equal(fetches, 1);
    assert.strictEqual(a, b);
    assert.equal(a.text, 'coalesced');
  }

  // single-flight cleanup: an error propagates, is not cached, and the next call refetches.
  {
    reset();
    let fetches = 0;
    fetchImpl = async (url) => {
      fetches += 1;
      return response('boom', { status: 500, url });
    };
    const url = 'https://cache.test/error';
    await assert.rejects(fetchDoc(url), (err) => err instanceof ToolError && err.code === 'upstream_error');
    await assert.rejects(fetchDoc(url), (err) => err instanceof ToolError && err.code === 'upstream_error');
    assert.equal(fetches, 2);
  }

  // cache: true LRU capped at 16, expired entries dropped and refetched, hits ignore deadlines.
  {
    reset();
    fetchImpl = async (url) => response('doc', { url });
    const urls = Array.from({ length: 16 }, (_, i) => `https://cache.test/lru/${i}`);
    for (const url of urls) await fetchDoc(url);
    assert.equal(calls(), 16);

    // Touch the oldest entry: cache hit, no fetch, and it becomes newest.
    const touched = await fetchDoc(urls[0]);
    assert.equal(touched.text, 'doc');
    assert.equal(calls(), 16);

    // A 17th URL evicts the LRU entry (urls[1]), not the touched urls[0].
    const extra = 'https://cache.test/lru/16';
    await fetchDoc(extra);
    assert.equal(calls(), 17);
    await fetchDoc(urls[0]);
    await fetchDoc(urls[2]);
    await fetchDoc(extra);
    assert.equal(calls(), 17);
    await fetchDoc(urls[1]);
    assert.equal(calls(), 18);

    // TTL: a hit inside 5 minutes, an expired entry dropped on read and refetched.
    const ttlUrl = 'https://cache.test/ttl';
    await fetchDoc(ttlUrl);
    const afterTtl = calls();
    await fetchDoc(ttlUrl);
    assert.equal(calls(), afterTtl);
    now += TTL_MS;
    await fetchDoc(ttlUrl);
    assert.equal(calls(), afterTtl + 1);

    // A cached URL is still served when the caller's deadline is already exhausted.
    const fromCache = await fetchDoc(ttlUrl, { deadline: now - 1 });
    assert.equal(fromCache.text, 'doc');
    assert.equal(calls(), afterTtl + 1);
  }

  // key rotation: 401 triggers a fresh key-page read (not the cached page) and a retry.
  {
    reset();
    const companyPage = 'https://www.ycombinator.com/companies';
    const queryUrl = 'https://45BWZJ1SGC-dsn.algolia.net/1/indexes/YCCompany_production/query';
    let pageHits = 0;
    const keysUsed = [];
    fetchImpl = async (url, init) => {
      if (url === companyPage) {
        pageHits += 1;
        return response(pageHtml(pageHits === 1 ? 'key1' : 'key2'), { url });
      }
      assert.equal(url, queryUrl);
      const key = init.headers['x-algolia-api-key'];
      keysUsed.push(key);
      if (key === 'key1') return response('unauthorized', { status: 401, url });
      return response(JSON.stringify({ hits: [{ name: 'Stripe' }] }), { url });
    };
    const result = await algolia('YCCompany_production', { query: 'stripe' });
    assert.deepEqual(result, { hits: [{ name: 'Stripe' }] });
    assert.equal(pageHits, 2);
    assert.deepEqual(keysUsed, ['key1', 'key2']);
  }

  // timeout budget: one 20 s deadline shared by key fetch, query and retry.
  {
    reset();
    const foundersPage = 'https://www.ycombinator.com/founders';
    const queryUrl = 'https://45BWZJ1SGC-dsn.algolia.net/1/indexes/YCUsers_production/query';
    const timeouts = [];
    AbortSignal.timeout = (ms) => {
      timeouts.push(ms);
      return AbortSignal.abort();
    };

    let pageHits = 0;
    let queryHits = 0;
    const start = now;
    fetchImpl = async (url) => {
      if (url === foundersPage) {
        pageHits += 1;
        now += pageHits === 1 ? 6_000 : 3_000;
        return response(pageHtml('keyA'), { url });
      }
      assert.equal(url, queryUrl);
      queryHits += 1;
      if (queryHits === 1) {
        now += 7_000;
        return response('unauthorized', { status: 401, url });
      }
      now += 500;
      return response(JSON.stringify({ hits: [] }), { url });
    };
    const result = await algolia('YCUsers_production', { query: 'stripe' });
    assert.deepEqual(result, { hits: [] });
    assert.equal(queryHits, 2);
    assert.deepEqual(timeouts, [20_000, 14_000, 7_000, 4_000]);
    assert.ok(now - start <= 20_000, `budget exceeded: ${now - start} ms`);

    // Exhausted budget: the retry key re-read rejects with timeout and sends no query.
    timeouts.length = 0;
    let queriesAfter = 0;
    let pagesAfter = 0;
    fetchImpl = async (url) => {
      if (url === foundersPage) {
        pagesAfter += 1;
        return response(pageHtml('keyB'), { url });
      }
      assert.equal(url, queryUrl);
      queriesAfter += 1;
      now += 20_000;
      return response('unauthorized', { status: 401, url });
    };
    await assert.rejects(
      algolia('YCUsers_production', { query: 'stripe' }),
      (err) => err instanceof ToolError && err.code === 'timeout',
    );
    assert.equal(queriesAfter, 1);
    assert.equal(pagesAfter, 0);
    assert.deepEqual(timeouts, [15_000]);
  }
}

try {
  await main();
} finally {
  globalThis.fetch = realFetch;
  Date.now = realDateNow;
  AbortSignal.timeout = realSignalTimeout;
}
console.log('unit ok');
