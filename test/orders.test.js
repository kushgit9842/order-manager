import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openLocalDatabase } from '../src/local.js';
import worker, { api } from '../src/worker.js';

test('order, collision override, payments, catalog snapshots, and database persistence', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'order-manager-test-'));
  const databasePath = join(directory, 'studio.sqlite');
  let database = openLocalDatabase(databasePath);
  async function send(path, body, expected = 200) {
    const request = new Request('http://localhost' + path, body === undefined ? undefined : {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const response = await api(request, database.db);
    const data = await response.json();
    assert.equal(response.status, expected, JSON.stringify(data));
    return data;
  }

  try {
    assert.equal((await send('/api/studio')).services.length, 0);
    const { id: serviceId } = await send('/api/services', { name: 'Standard order', category: 'General', price: 1_299_900 }, 201);
    const booking = {
      name: 'Sample Customer', phone: '5550100', date: '2027-02-05', time: '10:00',
      service_id: serviceId, price: 1_299_900, people: 1, status: 'Confirmed',
    };
    const { id } = await send('/api/bookings', booking, 201);
    const warning = await send('/api/bookings', { ...booking, name: 'Second Customer' }, 409);
    assert.equal(warning.conflict.name, booking.name);
    const { id: second } = await send('/api/bookings', { ...booking, name: 'Second Customer', allowConflict: true }, 201);
    await send('/api/bookings/' + second, { ...booking, name: 'Second Customer', date: '2027-02-06', status: 'Cancelled' });
    const paymentPath = '/api/bookings/' + id + '/payment';
    await send(paymentPath, { amount: 300_000, date: '2027-01-04', kind: 'Deposit', method: 'Online' });
    await send(paymentPath, { amount: 1_100_000, date: '2027-02-05', kind: 'Final payment', method: 'Cash' }, 409);
    await send(paymentPath, { amount: 999_900, date: '2027-02-05', kind: 'Final payment', method: 'Cash' });
    await send(paymentPath, { amount: 400_000, date: '2027-01-04', kind: 'Deposit', method: 'Online' }, 409);
    await send('/api/bookings/' + id, { ...booking, price: 1_299_800 }, 409);
    await send('/api/bookings/' + id, { ...booking, status: 'Completed' });
    await send('/api/services/' + serviceId, { name: 'Standard package', category: 'General', price: 1_499_900, active: false });
    await send('/api/bookings', { ...booking, date: '2027-02-08' }, 400);
    await send('/api/bookings/' + id, { ...booking, notes: 'Order packed.', status: 'Completed' });
    const delivery = { id: crypto.randomUUID(), name: 'Delivery', category: 'Fulfillment', price: 120_000, active: true };
    const created = await send('/api/services', delivery, 201);
    assert.deepEqual(await send('/api/services', delivery), created);
    await send('/api/services', { ...delivery, price: 130_000 }, 409);
    await send('/api/bookings', { ...booking, date: '2027-02-30' }, 400);

    database.close();
    database = openLocalDatabase(databasePath);
    const studio = await send('/api/studio');
    assert.equal(studio.bookings.length, 2);
    const saved = studio.bookings.find(item => item.id === id);
    assert.equal(saved.service_name, 'Standard order');
    assert.equal(saved.price, 1_299_900);
    assert.equal(saved.status, 'Completed');
    assert.equal(studio.payments.length, 2);
    assert.equal(studio.payments[0].date, '2027-01-04');
    assert.equal(studio.payments.reduce((sum, payment) => sum + payment.amount, 0), saved.price);
    assert.equal(studio.services.length, 2);
  } finally {
    database.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('the deployed API defaults to private and rejects malformed access tokens', async () => {
  const endpoint = 'https://studio.example/api/studio';
  assert.equal((await worker.fetch(new Request(endpoint), {})).status, 401);
  const env = { ACCESS_TEAM_DOMAIN: 'studio.cloudflareaccess.com', ACCESS_AUD: 'studio', OWNER_EMAIL: 'owner@example.com' };
  const request = new Request(endpoint, { headers: { 'Cf-Access-Jwt-Assertion': 'bad.token.value' } });
  assert.equal((await worker.fetch(request, env)).status, 401);
});

test('only a signed Cloudflare token for the configured owner and audience can read studio data', async (context) => {
  const database = openLocalDatabase(':memory:');
  context.after(database.close);
  const algorithm = {
    name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256',
  };
  const keys = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
  const publicKey = await crypto.subtle.exportKey('jwk', keys.publicKey);
  const domain = 'order-manager-test.cloudflareaccess.com';
  const issuer = 'https://' + domain;
  const owner = 'owner@example.com';
  const audience = 'studio';
  const env = { ACCESS_TEAM_DOMAIN: domain, ACCESS_AUD: audience, OWNER_EMAIL: owner, DB: database.db };
  context.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, issuer + '/cdn-cgi/access/certs');
    return Response.json({ keys: [{ ...publicKey, kid: 'test-key' }] });
  });
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'RS256', kid: 'test-key' });
  async function token(overrides) {
    const payload = encode({ iss: issuer, aud: [audience], exp: Date.now() / 1000 + 300, email: owner, ...overrides });
    const message = header + '.' + payload;
    const signature = await crypto.subtle.sign(algorithm, keys.privateKey, new TextEncoder().encode(message));
    return message + '.' + Buffer.from(signature).toString('base64url');
  }
  const studio = jwt => worker.fetch(new Request('https://studio.example/api/studio', {
    headers: { 'Cf-Access-Jwt-Assertion': jwt },
  }), env);
  const accepted = await studio(await token());
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json()).services.length, 0);
  assert.equal((await studio(await token({ email: 'other@example.com' }))).status, 401);
  assert.equal((await studio(await token({ aud: ['other-app'] }))).status, 401);
  const signed = await token();
  assert.equal((await studio(signed.slice(0, signed.lastIndexOf('.') + 1) + 'AAAA')).status, 401);
});
