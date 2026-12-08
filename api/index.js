import pg from 'pg';
import { withPostgres } from '../src/postgres.js';
import { api } from '../src/worker.js';
import { parseWorkspace } from '../src/workspace.js';

let pool;

function reply(value, status = 200) {
  return Response.json(value, {
    status,
    headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}

async function orders(request) {
  const url = new URL(request.url);
  if (url.pathname === '/api' || url.pathname === '/api/') {
    const route = url.searchParams.get('route') ?? '';
    if (!/^(?:studio|services(?:\/[a-z0-9-]+)?|bookings(?:\/[a-z0-9-]+(?:\/payment)?)?)$/i.test(route)) {
      return reply({ error: 'Not found.' }, 404);
    }
    url.pathname = '/api/' + route;
    url.search = '';
    request = new Request(url, request);
  }
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    return reply({ error: 'The order database connection is not configured.' }, 503);
  }

  let profile;
  try {
    ({ profile } = parseWorkspace(process.env.WORKSPACE_PROFILE));
  } catch {
    return reply({ error: 'The workspace settings are invalid.' }, 503);
  }
  if (!pool) {
    pool = new pg.Pool({ connectionString, max: 2, connectionTimeoutMillis: 7000 });
    pool.on('error', error => console.error('Idle database connection failed', error.code ?? error.name));
  }
  try {
    return await withPostgres(pool, request.method === 'POST', db => api(request, db, profile));
  } catch (error) {
    console.error('Order database operation failed', error.code ?? error.name);
    return reply({ error: 'Could not reach the order database. Please try again.' }, 503);
  }
}

export default { fetch: orders };
