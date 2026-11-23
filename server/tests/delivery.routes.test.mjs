import test from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { deliveryRoutes } from '../delivery/routes.mjs';
import { PushError } from '../delivery/push.mjs';

function appWith(push, requireViewer = () => ({ id: 7 })) {
  const app = new Hono();
  app.route('/api/push', deliveryRoutes({ push, requireViewer }));
  return app;
}

test('delivery routes preserve subscribe, device-list and test payload shapes', async () => {
  const calls = [];
  const push = {
    enabled: true,
    subscribe: (id, body, options) => { calls.push(['subscribe', id, body, options]); return { created: true, device: { id: 3, device: null, createdAt: '2026-01-01T00:00:00.000Z', lastOkAt: null } }; },
    unsubscribe: () => ({ removed: false }),
    subscribeApns: () => ({ created: true, device: { id: 'apns:1', transport: 'apns' } }),
    unsubscribeApns: () => ({ removed: false }),
    listDevices: () => [{ id: 3, device: null, createdAt: '2026-01-01T00:00:00.000Z', lastOkAt: null }],
    removeDevice: () => {},
    sendTest: async (id, input) => { calls.push(['test', id, input]); return { sent: 1, failed: 0, removed: 0 }; },
  };
  const app = appWith(push);
  const sub = await app.request('/api/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'fixture' }, body: JSON.stringify({ endpoint: 'fixture' }) });
  assert.equal(sub.status, 201);
  assert.deepEqual(await sub.json(), { device: { id: 3, device: null, createdAt: '2026-01-01T00:00:00.000Z', lastOkAt: null } });
  const devices = await app.request('/api/push/devices');
  assert.deepEqual(await devices.json(), { items: [{ id: 3, device: null, createdAt: '2026-01-01T00:00:00.000Z', lastOkAt: null }], nextCursor: null });
  const testResponse = await app.request('/api/push/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ testId: 'receipt_123' }) });
  assert.deepEqual(await testResponse.json(), { sent: 1, failed: 0, removed: 0 });
  assert.deepEqual(calls.at(-1), ['test', 7, { testId: 'receipt_123' }]);
});

test('delivery routes keep malformed test requests out of the rate limiter and reject anonymous callers', async () => {
  let testCalls = 0;
  const push = {
    enabled: true,
    sendTest: async () => { testCalls++; return { sent: 0, failed: 0, removed: 0 }; },
  };
  const app = appWith(push);
  const malformed = await app.request('/api/push/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ unexpected: true }) });
  assert.equal(malformed.status, 400);
  assert.equal(testCalls, 0);

  const anonymous = appWith(push, () => { throw new PushError('unauthenticated', 401, '请先登录'); });
  const response = await anonymous.request('/api/push/devices');
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: { code: 'unauthenticated', message: '请先登录' } });
});

