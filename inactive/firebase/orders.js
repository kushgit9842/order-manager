import { createRemoteJWKSet, jwtVerify } from 'jose';
import pg from 'pg';
import { withPostgres } from '../../src/postgres.js';
import { api } from '../../src/worker.js';
import { parseWorkspace } from '../../src/workspace.js';

const signingKeys = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);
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
  const { profile } = parseWorkspace(env.WORKSPACE_PROFILE);
  return { firebase, owner, profile, connectionString: env.DATABASE_URL };
}

async function verifyToken(token, projectId) {
  const { payload, protectedHeader } = await jwtVerify(token, signingKeys, {
    algorithms: ['RS256'],
    audience: projectId,
    issuer: 'https://securetoken.google.com/' + projectId,
    requiredClaims: ['exp', 'iat', 'sub', 'auth_time'],
  });
  const now = Math.floor(Date.now() / 1000);
  if (typeof protectedHeader.kid !== 'string' || payload.aud !== projectId ||
      typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128 ||
      !Number.isFinite(payload.iat) || payload.iat > now ||
      !Number.isFinite(payload.auth_time) || payload.auth_time > now) {
    throw new Error('Invalid Firebase ID token claims.');
  }
  return payload;
}

async function orders(request) {
  const url = new URL(request.url);
  if (url.pathname === '/api' || url.pathname === '/api/') {
    const route = url.searchParams.get('route') ?? '';
    if (!/^(?:config|studio|services(?:\/[a-z0-9-]+)?|bookings(?:\/[a-z0-9-]+(?:\/payment)?)?)$/i.test(route)) {
      return reply({ error: 'Not found.' }, 404);
    }
    url.pathname = '/api/' + route;
    url.search = '';
    request = new Request(url, request);
  }
  let options;
  try {
    options = settings(process.env);
  } catch {
    return reply({ error: 'The online workspace is still being configured.' }, 503);
  }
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
    return await withPostgres(pool, request.method === 'POST', db => api(request, db, options.profile));
  } catch (error) {
    console.error('Order database operation failed', error.code ?? error.name);
    return reply({ error: 'Could not reach the order database. Please try again.' }, 503);
  }
}

export default { fetch: orders };
