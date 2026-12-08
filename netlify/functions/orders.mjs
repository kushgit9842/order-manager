import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import pg from 'pg';
import { withPostgres } from '../../src/postgres.js';
import { api } from '../../src/worker.js';

export const config = {
  path: ['/api/config', '/api/studio', '/api/bookings', '/api/bookings/:id', '/api/bookings/:id/payment', '/api/services', '/api/services/:id'],
};

const firebaseFields = ['apiKey', 'authDomain', 'projectId', 'appId'];
let pool;

function reply(value, status = 200) {
  return Response.json(value, {
    status,
    headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}

function settings(env) {
  const input = JSON.parse(env.FIREBASE_WEB_CONFIG ?? '{}');
  const firebase = Object.fromEntries(firebaseFields.map(key => [key, input?.[key]]));
  const owner = env.OWNER_EMAIL?.trim().toLowerCase();
  if (firebaseFields.some(key => typeof firebase[key] !== 'string' || !firebase[key]) ||
      !owner || !env.DATABASE_URL || env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Production settings are incomplete.');
  }
  return { firebase, owner, connectionString: env.DATABASE_URL };
}

function verifyToken(token, projectId) {
  const name = 'order-manager-' + projectId;
  const app = getApps().find(candidate => candidate.name === name) ?? initializeApp({ projectId }, name);
  return getAuth(app).verifyIdToken(token);
}

export default async function orders(request) {
  let options;
  try {
    options = settings(process.env);
  } catch {
    return reply({ error: 'The online workspace is still being configured.' }, 503);
  }
  const url = new URL(request.url);
  if (url.pathname === '/api/config') {
    return request.method === 'GET' ? reply({ firebase: options.firebase }) : reply({ error: 'Method not allowed.' }, 405);
  }

  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return reply({ error: 'Sign in to continue.' }, 401);
  try {
    const identity = await verifyToken(token, options.firebase.projectId);
    if (identity.email_verified !== true || identity.email?.toLowerCase() !== options.owner ||
        identity.firebase?.sign_in_provider !== 'google.com') {
      return reply({ error: 'This Google account does not have owner access.' }, 403);
    }
  } catch {
    return reply({ error: 'Please sign in again.' }, 401);
  }

  if (!pool) {
    pool = new pg.Pool({ connectionString: options.connectionString, max: 2, connectionTimeoutMillis: 7000 });
    pool.on('error', error => console.error('Idle database connection failed', error.code ?? error.name));
  }
  try {
    return await withPostgres(pool, request.method === 'POST', db => api(request, db));
  } catch (error) {
    console.error('Order database operation failed', error.code ?? error.name);
    return reply({ error: 'Could not reach the order database. Please try again.' }, 503);
  }
}
