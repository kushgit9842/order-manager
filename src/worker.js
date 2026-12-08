const statuses = ['Confirmed', 'Completed', 'Cancelled'];
const idPattern = /^[a-z0-9-]{1,80}$/i;
const maxMoney = 100_000_000;
const json = (data, status = 200) => Response.json(data, {
  status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
});

class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function field(body, name, limit, required = false) {
  const value = body[name] ?? '';
  if (typeof value !== 'string' || value.trim().length > limit || (required && !value.trim())) {
    throw new InputError('Check the ' + name + ' field.');
  }
  return value.trim();
}

function money(value) {
  if (!Number.isInteger(value) || value <= 0 || value > maxMoney) {
    throw new InputError('Enter a valid amount between ₹0.01 and ₹10,00,000.');
  }
  return value;
}

function dateValue(value) {
  if (typeof value !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) {
    throw new InputError('Choose a valid date between 2000 and 2099.');
  }
  const date = new Date(value + 'T00:00:00Z');
  if (isNaN(+date) || date.toISOString().slice(0, 10) !== value) {
    throw new InputError('Choose a valid date.');
  }
  return value;
}

function queries(db) {
  const statement = (sql, values) => db.prepare(sql).bind(...values);
  return {
    get: (sql, ...values) => statement(sql, values).first(),
    all: async (sql, ...values) => (await statement(sql, values).all()).results,
    run: async (sql, ...values) => (await statement(sql, values).run()).meta.changes,
  };
}

async function findConflict(q, date, time, id) {
  return q.get(`SELECT name, service_name FROM bookings
    WHERE date=? AND time=? AND id<>? AND status='Confirmed' ORDER BY created_at LIMIT 1`, date, time, id);
}

async function saveBooking(q, body, existingId) {
  const id = existingId ?? crypto.randomUUID();
  const name = field(body, 'name', 100, true);
  const phone = field(body, 'phone', 30);
  const date = dateValue(body.date);
  const time = field(body, 'time', 5, true);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new InputError('Choose a valid time.');
  const venue = field(body, 'venue', 180);
  const notes = field(body, 'notes', 2000);
  const people = body.people ?? 1;
  if (!Number.isInteger(people) || people < 1 || people > 99) throw new InputError('Enter a quantity from 1 to 99.');
  const price = money(body.price);
  const status = body.status ?? 'Confirmed';
  if (!statuses.includes(status)) throw new InputError('Choose a valid order status.');

  const existing = existingId ? await q.get('SELECT * FROM bookings WHERE id=?', id) : null;
  if (existingId && !existing) throw new InputError('Order not found.', 404);
  const serviceId = field(body, 'service_id', 80, true);
  const service = await q.get('SELECT * FROM services WHERE id=?', serviceId);
  if (!service || (!service.active && existing?.service_id !== serviceId)) throw new InputError('Choose an active catalog item.');
  const serviceName = existing?.service_id === serviceId ? existing.service_name : service.name;
  const skipWarning = body.allowConflict === true || status !== 'Confirmed';
  const noConflict = `(?=1 OR NOT EXISTS(SELECT 1 FROM bookings WHERE date=? AND time=? AND id<>? AND status='Confirmed'))`;
  const conflictParams = [Number(skipWarning), date, time, id];
  const fields = [name, phone, date, time, venue, people, notes, serviceId, serviceName, price, status];

  const changes = existing
    ? await q.run(`UPDATE bookings SET name=?,phone=?,date=?,time=?,venue=?,people=?,notes=?,service_id=?,service_name=?,price=?,status=?
      WHERE id=? AND ${noConflict} AND ?>=COALESCE((SELECT SUM(amount) FROM payments WHERE booking_id=?),0)`,
      ...fields, id, ...conflictParams, price, id)
    : await q.run(`INSERT INTO bookings (id,name,phone,date,time,venue,people,notes,service_id,service_name,price,status)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE ${noConflict}`, id, ...fields, ...conflictParams);

  if (!changes) {
    const conflict = skipWarning ? null : await findConflict(q, date, time, id);
    if (conflict) return json({ error: 'Another order is scheduled at this time.', conflict }, 409);
    throw new InputError('The agreed price cannot be less than the amount already received.', 409);
  }
  return json({ id }, existing ? 200 : 201);
}

async function savePayment(q, id, body) {
  const booking = await q.get('SELECT id FROM bookings WHERE id=?', id);
  if (!booking) throw new InputError('Order not found.', 404);
  const amount = money(body.amount);
  const date = dateValue(body.date);
  const { method, kind } = body;
  if (!['Online', 'Cash'].includes(method)) throw new InputError('Choose a payment method.');
  if (!['Deposit', 'Final payment'].includes(kind)) throw new InputError('Choose a payment type.');
  const reference = field(body, 'reference', 100);
  const changes = await q.run(`INSERT INTO payments (id,booking_id,amount,method,kind,date,reference)
    SELECT ?,id,?,?,?,?,? FROM bookings WHERE id=? AND price >= ? +
    COALESCE((SELECT SUM(amount) FROM payments WHERE booking_id=? AND kind<>?),0)
    ON CONFLICT(booking_id,kind) DO UPDATE SET amount=excluded.amount,method=excluded.method,
    date=excluded.date,reference=excluded.reference`,
    crypto.randomUUID(), amount, method, kind, date, reference, id, amount, id, kind);
  if (!changes) throw new InputError('This would make the total received higher than the booking price.', 409);
  return json({ ok: true });
}

async function saveService(q, body, id) {
  const name = field(body, 'name', 120, true);
  const category = field(body, 'category', 60, true);
  const details = field(body, 'details', 2000);
  const price = money(body.price);
  const active = body.active === false ? 0 : 1;
  if (id) {
    const service = await q.get('UPDATE services SET name=?,category=?,details=?,price=?,active=? WHERE id=? RETURNING *',
      name, category, details, price, active, id);
    if (!service) throw new InputError('Catalog item not found.', 404);
    return json({ id, service });
  }
  const newId = body.id === undefined ? crypto.randomUUID() : field(body, 'id', 80, true);
  if (!idPattern.test(newId)) throw new InputError('Check the id field.');
  const inserted = await q.get('INSERT INTO services(id,name,category,details,price,active) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING *',
    newId, name, category, details, price, active);
  const service = inserted ?? await q.get('SELECT * FROM services WHERE id=?', newId);
  if (!service || service.name !== name || service.category !== category || service.details !== details ||
      service.price !== price || service.active !== active) {
    throw new InputError('An item was already saved from this form. Close it, refresh the page, and edit the saved item.', 409);
  }
  return json({ id: newId, service }, inserted ? 201 : 200);
}

export async function api(request, db, profile) {
  const url = new URL(request.url);
  const [, , resource, id, action, extra] = url.pathname.split('/');
  if (extra || (id && !idPattern.test(id))) return json({ error: 'Not found.' }, 404);
  const q = queries(db);
  try {
    if (request.method === 'GET' && resource === 'studio' && !id) {
      const [services, bookings, payments] = await Promise.all([
        q.all('SELECT * FROM services ORDER BY category,name'),
        q.all('SELECT * FROM bookings ORDER BY date,time,created_at'),
        q.all('SELECT * FROM payments ORDER BY date'),
      ]);
      return json({ services, bookings, payments, profile });
    }
    if (request.method !== 'POST') return json({ error: 'Not found.' }, 404);
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return json({ error: 'Invalid request origin.' }, 403);
    if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) {
      return json({ error: 'Expected JSON.' }, 415);
    }
    const raw = await request.text();
    if (raw.length > 16000) return json({ error: 'Request is too large.' }, 413);
    let body;
    try { body = JSON.parse(raw); } catch { throw new InputError('Invalid request.'); }
    if (!body || Array.isArray(body) || typeof body !== 'object') throw new InputError('Invalid request.');
    if (resource === 'bookings' && !action) return await saveBooking(q, body, id);
    if (resource === 'bookings' && id && action === 'payment') return await savePayment(q, id, body);
    if (resource === 'services' && !action) return await saveService(q, body, id);
    return json({ error: 'Not found.' }, 404);
  } catch (error) {
    if (!(error instanceof InputError)) console.error(error);
    return json({ error: error instanceof InputError ? error.message : 'Something went wrong. Please try again.' },
      error instanceof InputError ? error.status : 500);
  }
}

const decode = (segment) => Uint8Array.from(atob(segment.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
const claims = (segment) => JSON.parse(new TextDecoder().decode(decode(segment)));
let keyCache;

async function authorized(request, env) {
  const { ACCESS_TEAM_DOMAIN: domain, ACCESS_AUD: audience, OWNER_EMAIL: owner } = env;
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || !domain || !audience || !owner || !/^[a-z0-9-]+\.cloudflareaccess\.com$/i.test(domain)) return false;
  const issuer = 'https://' + domain;
  try {
    const segments = token.split('.');
    if (segments.length !== 3) return false;
    const [header, payload, signature] = segments;
    const { alg, kid } = claims(header);
    const { iss, aud, exp, nbf, email } = claims(payload);
    const now = Date.now() / 1000;
    if (alg !== 'RS256' || typeof kid !== 'string' || iss !== issuer || !Array.isArray(aud) ||
      !aud.includes(audience) || !Number.isFinite(exp) || exp <= now ||
      (nbf !== undefined && (!Number.isFinite(nbf) || nbf > now)) ||
      email?.toLowerCase() !== owner.toLowerCase()) return false;
    if (keyCache?.issuer !== issuer || keyCache.until < now) {
      const response = await fetch(issuer + '/cdn-cgi/access/certs');
      if (!response.ok) return false;
      keyCache = { issuer, until: now + 300, keys: (await response.json()).keys };
    }
    const jwk = keyCache.keys.find(key => key.kid === kid);
    if (!jwk) return false;
    const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['verify']);
    return await crypto.subtle.verify(algorithm, key, decode(signature), new TextEncoder().encode(header + '.' + payload));
  } catch {
    return false;
  }
}

export default {
  async fetch(request, env) {
    if (!new URL(request.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (!(await authorized(request, env))) return json({ error: 'Owner access is required.' }, 401);
    return api(request, env.DB);
  },
};
