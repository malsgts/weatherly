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
});
