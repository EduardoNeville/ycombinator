// HTTP surface for this stand-in: three GETs and one POST, node:http only.
import { createServer } from 'node:http';
import { ToolError } from './lib.mjs';
import { PROVIDER, ENDPOINTS, HANDLERS } from './handler.mjs';

const PORT = Number(process.env.PORT ?? 8080);
const HOST = process.env.HOST || '0.0.0.0';
const BODY_LIMIT = 64 * 1024;

// A handler's ToolError code is the only thing that decides a status here.
const STATUS = { invalid_input: 400, not_found: 404, upstream_error: 502, upstream_invalid: 502, timeout: 504 };
const UPSTREAM_MESSAGE = 'the upstream request failed';
const TIMEOUT_MESSAGE = 'the upstream request timed out';

const send = (res, status, body) => {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) });
  res.end(text);
};

// Never forward an unexpected error: its message and stack can carry fetch
// internals, and the caller only needs the code.
const fail = (res, err) => {
  const code = typeof err?.code === 'string' && Object.hasOwn(STATUS, err.code) ? err.code : null;
  if (code) return send(res, STATUS[code], { ok: false, error: { code, message: String(err.message) } });
  const timedOut = err?.name === 'TimeoutError';
  send(res, timedOut ? 504 : 502, {
    ok: false,
    error: { code: timedOut ? 'timeout' : 'upstream_error', message: timedOut ? TIMEOUT_MESSAGE : UPSTREAM_MESSAGE },
  });
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > BODY_LIMIT) {
        settled = true;
        reject(new ToolError('invalid_input', 'request body must be 64 KB or less'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });

async function run(res, raw) {
  let body;
  try {
    body = JSON.parse(raw || '{}');
  } catch {
    throw new ToolError('invalid_input', 'body must be JSON like {"endpoint":"ycombinator--get-company","input":{"slug":"airbnb"}}');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ToolError('invalid_input', 'body must be a JSON object');

  const { endpoint, input = {} } = body;
  if (typeof endpoint !== 'string' || endpoint === '') throw new ToolError('invalid_input', 'endpoint must be a non-empty string');
  if (!Object.hasOwn(HANDLERS, endpoint)) throw new ToolError('not_found', 'unknown endpoint');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ToolError('invalid_input', 'input must be a JSON object');

  send(res, 200, { ok: true, endpoint, data: await HANDLERS[endpoint](input) });
}

const openapi = () => ({
  openapi: '3.1.0',
  info: { title: `${PROVIDER.name} (free stand-in)`, version: '0.1.0', description: PROVIDER.description },
  servers: [{ url: `http://localhost:${PORT}` }],
  paths: {
    '/health': { get: { summary: 'Liveness', responses: { 200: { description: '{ ok, provider, endpoints }' } } } },
    '/openapi.json': { get: { summary: 'This document', responses: { 200: { description: 'OpenAPI 3.1' } } } },
    '/v1/run': {
      post: {
        summary: 'Run one endpoint',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['endpoint'],
                properties: { endpoint: { type: 'string', enum: ENDPOINTS.map((e) => e.id) }, input: { type: 'object' } },
              },
            },
          },
        },
        responses: {
          200: { description: '{ ok: true, endpoint, data }' },
          400: { description: 'invalid_input or malformed JSON' },
          404: { description: 'unknown endpoint' },
          502: { description: 'upstream_error or upstream_invalid' },
          504: { description: 'timeout' },
        },
      },
    },
  },
  // One schema per endpoint id, so a client can validate its input before calling.
  components: {
    schemas: Object.fromEntries(
      ENDPOINTS.map((e) => [e.id, { ...e.input, title: e.name, description: e.description }]),
    ),
  },
});

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  try {
    if (req.method === 'GET' && pathname === '/health') {
      return send(res, 200, { ok: true, provider: PROVIDER.id, endpoints: ENDPOINTS.length });
    }
    if (req.method === 'GET' && pathname === '/openapi.json') return send(res, 200, openapi());
    if (pathname === '/v1/run') {
      if (req.method !== 'POST') throw new ToolError('invalid_input', 'use POST /v1/run');
      return await run(res, await readBody(req));
    }
    throw new ToolError('not_found', 'no such route');
  } catch (err) {
    fail(res, err);
  }
});

server.listen(PORT, HOST, () => console.log(`${PROVIDER.id} stand-in listening on ${HOST}:${server.address().port}`));
