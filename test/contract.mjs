// Offline HTTP contract test: `node test/contract.mjs`.
// Spawns server.mjs on an ephemeral port and checks the gateway contract over
// loopback. No upstream calls; exits 0 printing "contract ok", 1 with failures.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { ENDPOINTS } from '../handler.mjs';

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

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const JSON_TYPE = 'application/json; charset=utf-8';

const startServer = () => {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  const listening = new Promise((resolve, reject) => {
    let stdout = '';
    const timer = setTimeout(() => reject(new Error(`server did not print a listening line within 10s (stderr: ${stderr.trim()})`)), 10_000);
    const onData = (chunk) => {
      stdout += chunk;
      const m = stdout.match(/listening on [^\n]*:(\d+)/);
      if (!m) return;
      clearTimeout(timer);
      child.stdout.off('data', onData);
      resolve(Number(m[1]));
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', onData);
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      reject(new Error(`server exited early (code=${code}, signal=${signal}, stderr: ${stderr.trim()})`));
    });
  });
  return { child, listening };
};

const stopServer = async (child) => {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  await exited;
};

const errorEnvelope = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'body is not an object';
  if (body.ok !== false) return 'ok is not false';
  if (Object.keys(body).length !== 2 || !body.error || typeof body.error !== 'object' || Array.isArray(body.error)) {
    return 'body keys are not exactly ok and error';
  }
  if (Object.keys(body.error).length !== 2) return 'error keys are not exactly code and message';
  if (typeof body.error.code !== 'string' || body.error.code === '') return 'error.code is not a non-empty string';
  if (typeof body.error.message !== 'string' || body.error.message === '') return 'error.message is not a non-empty string';
  if ('stack' in body || 'stack' in body.error || 'trace' in body.error) return 'error leaks stack or trace';
  return null;
};

async function request(base, { name, method = 'GET', path, raw, headers = {} }) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: raw === undefined ? headers : { 'content-type': 'application/json', ...headers },
    body: raw,
  });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  check(`${name}: content-type is json`, res.headers.get('content-type') === JSON_TYPE, res.headers.get('content-type'));
  check(`${name}: cache-control is no-store`, res.headers.get('cache-control') === 'no-store', res.headers.get('cache-control'));
  check(`${name}: body is JSON`, body !== null, text.slice(0, 120));
  return { res, body };
}

async function expectError(base, test, status, code) {
  const { res, body } = await request(base, test);
  check(`${test.name}: status ${status}`, res.status === status, `got ${res.status}`);
  const problem = errorEnvelope(body);
  check(`${test.name}: error envelope`, problem === null, problem ?? undefined);
  check(`${test.name}: code ${code}`, body?.error?.code === code, String(body?.error?.code));
  check(`${test.name}: no stack trace in body`, body !== null && !/\n\s+at\s|stack|trace/i.test(JSON.stringify(body)));
}

async function main() {
  const { child, listening } = startServer();
  try {
    const port = await listening;
    const base = `http://127.0.0.1:${port}`;

    const health = await request(base, { name: 'GET /health', path: '/health' });
    check('GET /health: status 200', health.res.status === 200, `got ${health.res.status}`);
    check('GET /health: ok', health.body?.ok === true, JSON.stringify(health.body));
    check('GET /health: provider', health.body?.provider === 'ycombinator', health.body?.provider);
    check('GET /health: endpoints is 6', health.body?.endpoints === 6, String(health.body?.endpoints));

    const spec = await request(base, { name: 'GET /openapi.json', path: '/openapi.json' });
    check('GET /openapi.json: status 200', spec.res.status === 200, `got ${spec.res.status}`);
    check('GET /openapi.json: openapi 3.1.0', spec.body?.openapi === '3.1.0', spec.body?.openapi);
    const paths = Object.keys(spec.body?.paths ?? {});
    for (const p of ['/health', '/openapi.json', '/v1/run']) {
      check(`GET /openapi.json: paths include ${p}`, paths.includes(p), paths.join(', '));
    }
    const schemas = spec.body?.components?.schemas ?? {};
    const ids = ENDPOINTS.map((e) => e.id).sort();
    check('GET /openapi.json: schemas match ENDPOINTS ids', JSON.stringify(Object.keys(schemas).sort()) === JSON.stringify(ids), Object.keys(schemas).join(', '));
    for (const id of ids) {
      check(`GET /openapi.json: schema ${id} is an object schema`, schemas[id]?.type === 'object', String(schemas[id]?.type));
    }

    await expectError(base, { name: 'GET unknown route', path: '/no-such-route' }, 404, 'not_found');

    const errorCases = [
      { name: 'GET /v1/run', method: 'GET', path: '/v1/run' },
      { name: 'POST /v1/run malformed JSON', method: 'POST', path: '/v1/run', raw: '{not json' },
      { name: 'POST /v1/run array body', method: 'POST', path: '/v1/run', raw: '[1,2]' },
      {
        name: 'POST /v1/run body over 64 KiB',
        method: 'POST',
        path: '/v1/run',
        raw: JSON.stringify({ endpoint: 'ycombinator--search-jobs', input: { pad: 'x'.repeat(65 * 1024) } }),
      },
      { name: 'POST /v1/run missing endpoint', method: 'POST', path: '/v1/run', raw: '{}' },
      { name: 'POST /v1/run empty endpoint', method: 'POST', path: '/v1/run', raw: '{"endpoint":""}' },
      { name: 'POST /v1/run non-string endpoint', method: 'POST', path: '/v1/run', raw: '{"endpoint":5}' },
      { name: 'POST /v1/run non-object input', method: 'POST', path: '/v1/run', raw: '{"endpoint":"ycombinator--search-jobs","input":[]}' },
      { name: 'search-jobs unknown role (offline validation)', method: 'POST', path: '/v1/run', raw: '{"endpoint":"ycombinator--search-jobs","input":{"role":"astronaut"}}' },
      { name: 'get-company bad slug (offline validation)', method: 'POST', path: '/v1/run', raw: '{"endpoint":"ycombinator--get-company","input":{"slug":"../etc"}}' },
      { name: 'get-person-detail missing slug (offline validation)', method: 'POST', path: '/v1/run', raw: '{"endpoint":"ycombinator--get-person-detail","input":{}}' },
      { name: 'search-founders non-string query (offline validation)', method: 'POST', path: '/v1/run', raw: '{"endpoint":"ycombinator--search-founders","input":{"query":5}}' },
    ];
    for (const test of errorCases) await expectError(base, test, 400, 'invalid_input');
    await expectError(base, { name: 'POST /v1/run unknown endpoint', method: 'POST', path: '/v1/run', raw: '{"endpoint":"ycombinator--does-not-exist"}' }, 404, 'not_found');

    if (failures.length > 0) {
      console.error(`\n${failures.length} check(s) failed:`);
      for (const f of failures) console.error(`- ${f}`);
      process.exitCode = 1;
      return;
    }
    console.log('contract ok');
  } finally {
    await stopServer(child);
  }
}

main().catch(async (err) => {
  console.error(`contract test crashed: ${err?.name}: ${err?.message}`);
  process.exit(1);
});
