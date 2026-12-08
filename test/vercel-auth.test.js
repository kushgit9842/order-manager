import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';
import handler from '../inactive/firebase/orders.js';

const orders = handler.fetch;

test('inactive Firebase handler verifies owner tokens before connecting', async context => {
  const projectId = 'order-manager-test';
  const issuer = 'https://securetoken.google.com/' + projectId;
  const ownerEmail = 'owner@example.com';
  const env = {
    ...process.env,
    FIREBASE_WEB_CONFIG: JSON.stringify({
      projectId,
      apiKey: 'sample-public-key',
      authDomain: projectId + '.firebaseapp.com',
      appId: 'sample-app',
    }),
    OWNER_EMAIL: ownerEmail,
    WORKSPACE_PROFILE: JSON.stringify({ brand: 'Example Business', owner: 'Example Owner' }),
    DATABASE_URL: 'postgresql://local-test.invalid/orders',
    FIREBASE_AUTH_EMULATOR_HOST: '',
  };
  const previousEnv = process.env;
  process.env = env;
  context.after(() => { process.env = previousEnv; });

  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
  const publicJwk = await exportJWK(publicKey);
  const kid = 'firebase-test';
  context.mock.method(globalThis, 'fetch', async input => {
    assert.equal(String(input), 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
    return Response.json({ keys: [{ ...publicJwk, kid, alg: 'RS256' }] });
  });
  const client = {
    release() {},
    async query() { return { rows: [], rowCount: 1 }; },
  };
  const query = context.mock.method(client, 'query', client.query);
  const connect = context.mock.method(pg.Pool.prototype, 'connect', async () => client);
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    auth_time: now - 60,
    email: ownerEmail,
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
  };

  function sign(overrides = {}) {
    return new SignJWT({
      iss: issuer, aud: projectId, sub: 'test-owner', iat: now - 10, exp: now + 600,
      ...claims, ...overrides,
    }).setProtectedHeader({ alg: 'RS256', kid }).sign(privateKey);
  }
  const requestOrders = (token) => orders(new Request('https://example.test/api/studio', {
    headers: token ? { authorization: 'Bearer ' + token } : {},
  }));
  const config = await orders(new Request('https://example.test/api?route=config'));
  assert.equal(config.status, 200);
  const publicConfig = await config.json();
  assert.equal(publicConfig.firebase.projectId, projectId);
  assert.equal(publicConfig.profile, undefined);
  assert.equal((await requestOrders()).status, 401);
  assert.equal((await requestOrders('invalid')).status, 401);
  assert.equal((await requestOrders(await sign({ aud: 'another-project' }))).status, 401);
  assert.equal((await requestOrders(await sign({ exp: now - 1 }))).status, 401);
  assert.equal((await requestOrders(await sign({ auth_time: now + 100 }))).status, 401);
  assert.equal((await requestOrders(await sign({ email: 'other@example.com' }))).status, 403);
  assert.equal((await requestOrders(await sign({ email_verified: false }))).status, 403);
  assert.equal(connect.mock.callCount(), 0);
  const signed = await requestOrders(await sign());
  assert.equal(signed.status, 200);
  assert.equal((await signed.json()).profile.brand, 'Example Business');
  assert.equal(connect.mock.callCount(), 1);

  const newItem = await orders(new Request('https://example.test/api?route=services', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + await sign(), 'content-type': 'application/json', origin: 'https://example.test' },
    body: JSON.stringify({ name: 'Example service', category: 'General', price: 123400 }),
  }));
  assert.equal(newItem.status, 201);
  const insert = query.mock.calls.find(({ arguments: [sql] }) => sql.startsWith('INSERT INTO services'));
  assert.deepEqual(insert.arguments[1].slice(1), ['Example service', 'General', '', 123400, 1]);
});
