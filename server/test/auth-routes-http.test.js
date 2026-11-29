import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

// Real HTTP requests to the sign-up, sign-in code and password reset routes, with the database replaced
// by an in-memory stand-in so nothing leaves this machine. Only requests that stop before any mail or
// text message would be sent are made.
process.env.SUPABASE_URL = 'http://127.0.0.1:9';
delete process.env.SHOW_OTP_PREVIEW;

const fake = { users: [], rows: {}, writes: [] };

let server;
let base;
let authSendGuard;
let redis;

before(async () => {
  const { admin } = await import('../src/lib/supabase.js');
  ({ authSendGuard } = await import('../src/lib/authSendGuard.js'));
  ({ redis } = await import('../src/lib/redis.js'));
  const { errorHandler } = await import('../src/middleware/errors.js');
  const { default: authRouter } = await import('../src/routes/auth.routes.js');

  admin.auth.admin.listUsers = async () => ({ data: { users: fake.users }, error: null });
  admin.auth.admin.createUser = async (args) => {
    fake.writes.push(`createUser:${args.email}`);
    return { data: { user: { id: 'new-user-id' } }, error: null };
  };
  admin.auth.admin.updateUserById = async () => {
    fake.writes.push('updateUserById');
    return { data: null, error: null };
  };
  admin.auth.admin.deleteUser = async () => {
    fake.writes.push('deleteUser');
    return { data: null, error: null };
  };
  admin.auth.signInWithOtp = async () => ({ error: { message: 'disabled in tests' } });
  admin.auth.verifyOtp = async () => ({ data: null, error: { message: 'invalid token' } });
  admin.from = (table) => {
    const state = { col: null, value: null };
    const matching = () => (fake.rows[table] || []).filter((row) => state.col === null || String(row[state.col] || '').toLowerCase() === state.value);
    const chain = {
      select: () => chain,
      ilike: (col, pattern) => { state.col = col; state.value = String(pattern).replace(/\\/g, '').toLowerCase(); return chain; },
      eq: (col, value) => { state.col = col; state.value = String(value).toLowerCase(); return chain; },
      or: () => chain,
      in: () => chain,
      is: () => chain,
      order: () => chain,
      limit: async () => ({ data: matching(), error: null }),
      maybeSingle: async () => ({ data: matching()[0] || null, error: null }),
      single: async () => ({ data: matching()[0] || null, error: null }),
      upsert: () => { fake.writes.push(`${table}.upsert`); return chain; },
      insert: () => { fake.writes.push(`${table}.insert`); return chain; },
      update: () => { fake.writes.push(`${table}.update`); return chain; },
      delete: () => { fake.writes.push(`${table}.delete`); return chain; },
      then: (resolve) => resolve({ data: matching(), error: null }),
    };
    return chain;
  };

  const app = express();
  app.use(express.json());
  app.use('/api', authRouter);
  app.use(errorHandler);
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(() => {
  server?.close();
});

beforeEach(() => {
  fake.users = [];
  fake.rows = {};
  fake.writes = [];
  authSendGuard.reset();
});

const post = async (path, body) => {
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, retryAfter: res.headers.get('retry-after'), body: await res.json() };
};

const newGuest = (email) => ({ email, password: 'LongEnough1', first_name: 'Eve', last_name: 'Attacker', phone: '09171234567' });

describe('POST /auth/register', () => {
  test('refuses an address that already has an account and changes nothing', async () => {
    fake.rows.customers = [{ id: 'c1', email: 'taken-customer@example.com' }];
    fake.rows.profiles = [{ id: 'p1', email: 'taken-profile@example.com' }];
    fake.rows.employee_accounts = [{ id: 'e1', email: 'taken-staff@example.com' }];
    fake.users = [{ id: 'u1', email: 'taken-signin@example.com' }];

    for (const email of ['taken-customer@example.com', 'taken-profile@example.com', 'taken-staff@example.com', 'taken-signin@example.com']) {
      const res = await post('/auth/register', newGuest(email));
      assert.equal(res.status, 409, email);
      assert.equal(res.body.code, 'ACCOUNT_EXISTS', email);
      assert.match(res.body.message, /already exists/);
      assert.equal(res.body.token, undefined, email);
    }
    assert.deepEqual(fake.writes, []);
  });

  test('matches an existing address whatever its letter case', async () => {
    fake.rows.customers = [{ id: 'c1', email: 'Mixed.Case@Example.com' }];
    const res = await post('/auth/register', newGuest('mixed.case@example.com'));
    assert.equal(res.status, 409);
    assert.deepEqual(fake.writes, []);
  });

  test('stops one address after 3 attempts in 15 minutes and says when to try again', async () => {
    fake.rows.customers = [{ id: 'c1', email: 'busy@example.com' }];
    for (let i = 0; i < 3; i += 1) assert.equal((await post('/auth/register', newGuest('busy@example.com'))).status, 409);
    const res = await post('/auth/register', newGuest('busy@example.com'));
    assert.equal(res.status, 429);
    assert.equal(res.body.code, 'SEND_LIMIT');
    assert.match(res.body.message, /Try again in \d+ minutes/);
    assert.ok(Number(res.retryAfter) > 0);
  });

  test('a request with bad details is refused before it counts against the limit', async () => {
    fake.rows.customers = [{ id: 'c1', email: 'busy2@example.com' }];
    for (let i = 0; i < 12; i += 1) {
      const res = await post('/auth/register', { ...newGuest('busy2@example.com'), password: 'short' });
      assert.equal(res.status, 400);
    }
    assert.equal((await post('/auth/register', newGuest('busy2@example.com'))).status, 409);
  });
});

describe('POST /auth/forgot-password', () => {
  test('answers an unknown address exactly like a known one and sends nothing', async () => {
    const first = await post('/auth/forgot-password', { email: 'nobody-one@example.com' });
    const second = await post('/auth/forgot-password', { email: 'nobody-two@example.com' });
    assert.equal(first.status, 200);
    assert.deepEqual(second.body, first.body);
    assert.match(first.body.message, /If that email has an account/);
    assert.equal(first.body.channel, undefined);
    assert.deepEqual(fake.writes, []);
  });

  test('makes a second request for the same address wait', async () => {
    assert.equal((await post('/auth/forgot-password', { email: 'nobody-three@example.com' })).status, 200);
    const res = await post('/auth/forgot-password', { email: 'nobody-three@example.com' });
    assert.equal(res.status, 429);
    assert.match(res.body.message, /Please wait \d+ seconds/);
    assert.ok(Number(res.retryAfter) > 0);
  });

  test('stops one visitor after 10 requests in an hour, whatever the addresses', async () => {
    for (let i = 0; i < 10; i += 1) {
      assert.equal((await post('/auth/forgot-password', { email: `nobody-${i}@example.com` })).status, 200);
    }
    const res = await post('/auth/forgot-password', { email: 'nobody-extra@example.com' });
    assert.equal(res.status, 429);
    assert.equal(res.body.code, 'SEND_LIMIT');
  });
});

describe('POST /auth/check-duplicate', () => {
  test('stops one visitor after 40 lookups', async () => {
    for (let i = 0; i < 40; i += 1) {
      assert.equal((await post('/auth/check-duplicate', { email: `lookup-${i}@example.com` })).status, 200);
    }
    assert.equal((await post('/auth/check-duplicate', { email: 'lookup-extra@example.com' })).status, 429);
  });
});

describe('sign-in code and sign-up code requests', () => {
  const visitor = '127.0.0.1';

  test('POST /auth/otp/send makes a repeat request wait before anything is sent', async () => {
    authSendGuard.consume({ kind: 'login-code', email: 'wait@example.com', ip: visitor });
    const res = await post('/auth/otp/send', { email: 'wait@example.com' });
    assert.equal(res.status, 429);
    assert.match(res.body.message, /Please wait \d+ seconds/);
  });

  test('POST /auth/otp/send refuses a malformed address', async () => {
    for (const email of ['', 'no-at-sign', 'two@@example.com', 'a,b@example.com', `${'x'.repeat(260)}@example.com`]) {
      assert.equal((await post('/auth/otp/send', { email })).status, 400, email);
    }
  });

  test('POST /auth/signup/initiate makes a repeat request wait before any account or message is created', async () => {
    authSendGuard.consume({ kind: 'signup', email: 'newguest@example.com', ip: visitor });
    const res = await post('/auth/signup/initiate', newGuest('newguest@example.com'));
    assert.equal(res.status, 429);
    assert.deepEqual(fake.writes, []);
  });

  test('POST /auth/signup/resend-2fa makes a repeat request wait', async () => {
    await redis.set('signup_2fa:resend@example.com', { code: '111111', email: 'resend@example.com', profile: {}, expiresAt: Date.now() + 60000 }, 60);
    authSendGuard.consume({ kind: 'signup', email: 'resend@example.com', ip: visitor });
    const res = await post('/auth/signup/resend-2fa', { email: 'resend@example.com' });
    assert.equal(res.status, 429);
    const record = await redis.get('signup_2fa:resend@example.com');
    assert.equal(record.code, '111111');
  });
});

describe('POST /auth/otp/verify', () => {
  test('retires the code after 5 wrong guesses, so even the right code no longer works', async () => {
    const email = 'victim@example.com';
    await redis.set(`gmail_otp:${email}`, { code: '111111', email, name: 'Victim', attempts: 0 }, 600);

    for (let i = 0; i < 5; i += 1) {
      const res = await post('/auth/otp/verify', { email, code: `00000${i}` });
      assert.equal(res.status, 400, `guess ${i + 1}`);
    }
    assert.equal(await redis.get(`gmail_otp:${email}`), null);

    const right = await post('/auth/otp/verify', { email, code: '111111' });
    assert.equal(right.status, 429);
    assert.match(right.body.message, /Too many wrong codes/);
    assert.equal(right.body.session, undefined);
  });
});
