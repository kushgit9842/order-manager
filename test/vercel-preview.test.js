import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import handler from '../api/index.js';

test('Vercel opens the existing database without Firebase or database initialization', async context => {
  context.mock.property(process, 'env', {
    WORKSPACE_PROFILE: JSON.stringify({ brand: 'Example Workspace' }),
  });
  const queries = [];
  const client = {
    release() {},
    async query(sql) {
      queries.push(sql);
      return { rows: [], rowCount: 1 };
    },
  };
  const connect = context.mock.method(pg.Pool.prototype, 'connect', async function () {
    assert.equal(this.options.connectionString, process.env.DATABASE_URL);
    return client;
  });
  const getOrders = () => handler.fetch(new Request('https://example.test/api?route=studio'));
  assert.equal((await getOrders()).status, 503);
  assert.equal(connect.mock.callCount(), 0);

  process.env.DATABASE_URL = 'postgresql://existing-workspace.invalid/orders';
  const response = await getOrders();
  assert.equal(response.status, 200);
  assert.equal((await response.json()).profile.brand, 'Example Workspace');
  assert.equal((await handler.fetch(new Request('https://example.test/api?route=config'))).status, 404);
  assert.match(queries[0], /^BEGIN .* READ ONLY$/);
  assert.ok(queries.slice(1, -1).every(sql => /^SELECT\b/i.test(sql)));
  assert.equal(queries.at(-1), 'COMMIT');

  const item = await handler.fetch(new Request('https://example.test/api?route=services', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://example.test' },
    body: JSON.stringify({ name: 'Sample service', category: 'General', price: 120000 }),
  }));
  assert.equal(item.status, 201);
});
