import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server.mjs';

test('HTTP server serves the app, health probes, and rejects unsafe requests', async (t) => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const home = await fetch(base);
  assert.equal(home.status, 200); assert.match(await home.text(), /Your weather, at a glance/);
  assert.match(home.headers.get('content-security-policy'), /https:\/\/api.open-meteo.com/);
  assert.equal(home.headers.get('permissions-policy'), 'geolocation=(self)');
  assert.deepEqual(await (await fetch(`${base}/healthz`)).json(), { status: 'ok' });
  assert.equal((await fetch(`${base}/weather.js`)).headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.equal((await fetch(`${base}/package.json`)).status, 404);
  assert.equal((await fetch(`${base}/%2e%2e%2fserver.mjs`)).status, 403);
  assert.equal((await fetch(base, { method: 'POST' })).status, 405);
  assert.equal(await (await fetch(base, { method: 'HEAD' })).text(), '');
  assert.equal((await fetch(`${base}/fonts`)).status, 404);
});

test('static files revalidate with ETags and fonts are served with a long cache lifetime', async (t) => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const first = await fetch(`${base}/app.js`);
  const etag = first.headers.get('etag');
  assert.match(etag, /^W\/"[0-9a-f]+-[0-9a-f]+"$/);
  assert.equal(first.headers.get('cache-control'), 'no-cache');
  assert.equal((await fetch(`${base}/app.js`, { headers: { 'If-None-Match': etag } })).status, 304);
  const font = await fetch(`${base}/fonts/manrope-latin-wght-5.3.2.woff2`);
  assert.equal(font.status, 200);
  assert.equal(font.headers.get('content-type'), 'font/woff2');
  assert.match(font.headers.get('cache-control'), /immutable/);
  const csp = first.headers.get('content-security-policy');
  assert.doesNotMatch(csp, /unsafe-inline|googleapis|gstatic/);
});

test('keep-alive outlasts the load balancer idle timeout', () => {
  const server = createServer();
  assert.ok(server.keepAliveTimeout > 60_000);
  assert.ok(server.headersTimeout > server.keepAliveTimeout);
});
