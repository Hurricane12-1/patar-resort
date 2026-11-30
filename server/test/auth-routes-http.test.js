import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';

// Real HTTP requests to the sign-up, sign-in code and password reset routes, with the database replaced
// by an in-memory stand-in so nothing leaves this machine. Only requests that stop before any mail or
// text message would be sent are made.
process.env.SUPABASE_URL = 'http://127.0.0.1:9';
delete process.env.SHOW_OTP_PREVIEW;
for (const name of ['SMTP_USER', 'SMTP_PASS', 'GOOGLE_SMTP_USER', 'GOOGLE_SMTP_PASS', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM']) {
  process.env[name] = '';
}

const fake = { users: [], rows: {}, writes: [], failAuthUpdate: false };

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
  const { authenticate } = await import('../src/middleware/auth.js');

  admin.auth.admin.listUsers = async ({ page = 1, perPage = 50 } = {}) => ({
    data: { users: fake.users.slice((page - 1) * perPage, page * perPage) },
    error: null,
  });
  admin.auth.admin.createUser = async (args) => {
    fake.writes.push(`createUser:${args.email}`);
    return { data: { user: { id: 'new-user-id' } }, error: null };
  };
  admin.auth.admin.updateUserById = async (id) => {
    if (fake.failAuthUpdate) return { data: null, error: { message: 'sign-in service is down' } };
    fake.writes.push(`updateUserById:${id}`);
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
      then: (resolve, reject) => Promise.resolve({ data: matching(), error: null }).then(resolve, reject),
    };
    return chain;
  };

  const app = express();
  app.use(express.json());
  app.use('/api', authRouter);
  app.get('/api/gate-probe', authenticate, (req, res) => res.json({ ok: true }));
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
  fake.failAuthUpdate = false;
  authSendGuard.reset();
});

const post = async (path, body) => {
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, retryAfter: res.headers.get('retry-after'), body: await res.json() };
};

const newGuest = (email) => ({ email, password: 'LongEnough1', first_name: 'Eve', last_name: 'Attacker', phone: '09171234567' });

describe('POST /auth/register', () => {
  test('is retired: it creates no account, session or record for anyone', async () => {
    fake.rows.customers = [{ id: 'c1', email: 'taken-customer@example.com' }];
    for (const email of ['taken-customer@example.com', 'fresh-guest@example.com']) {
      const res = await post('/auth/register', newGuest(email));
      assert.equal(res.status, 410, email);
      assert.equal(res.body.token, undefined, email);
      assert.equal(res.body.session, undefined, email);
    }
    assert.deepEqual(fake.writes, []);
  });
});

describe('accounts still waiting for their 6-digit code', () => {
  const waitingUser = { id: 'pending-1', email: 'waiting@example.com', user_metadata: { confirmed: false } };

  const withSupabaseSignIn = async (user, run) => {
    const { admin } = await import('../src/lib/supabase.js');
    const original = admin.auth.signInWithPassword;
    admin.auth.signInWithPassword = async () => ({
      data: {
        user,
        session: { access_token: 'supabase-token', refresh_token: 'supabase-refresh', token_type: 'bearer', expires_in: 3600, user },
      },
      error: null,
    });
    try {
      return await run();
    } finally {
      admin.auth.signInWithPassword = original;
    }
  };

  test('POST /auth/login refuses it even when Supabase accepts the password, and returns no session', async () => {
    const res = await withSupabaseSignIn(waitingUser, () => post('/auth/login', { email: 'waiting@example.com', password: 'LongEnough1' }));
    assert.equal(res.status, 400);
    assert.match(res.body.message, /not confirmed yet/);
    assert.equal(res.body.token, undefined);
    assert.equal(res.body.session, undefined);
  });

  test('a token issued while the account was waiting is refused by protected routes', async () => {
    const secret = process.env.SUPABASE_JWT_SECRET || 'rock-view-dev-jwt-secret-very-secure-2026';
    const token = jwt.sign({ sub: 'pending-1', email: 'waiting@example.com', user_metadata: { confirmed: false } }, secret, { algorithm: 'HS256', expiresIn: '1h' });
    const res = await fetch(`${base}/gate-probe`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(res.status, 401);
  });

  test('a token for an account that has confirmed its code is accepted', async () => {
    const secret = process.env.SUPABASE_JWT_SECRET || 'rock-view-dev-jwt-secret-very-secure-2026';
    const token = jwt.sign({ sub: 'confirmed-1', email: 'confirmed@example.com', user_metadata: { confirmed: true } }, secret, { algorithm: 'HS256', expiresIn: '1h' });
    const res = await fetch(`${base}/gate-probe`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200);
  });
});

describe('POST /auth/signup/initiate', () => {
  test('holds the sign-up without saving any account or sending a code, and offers the channels', async () => {
    const res = await post('/auth/signup/initiate', newGuest('held@example.com'));
    assert.equal(res.status, 200);
    assert.equal(res.body.expires_in_seconds, 600);
    assert.match(res.body.channels.email, /^he\*+@example\.com$/);
    assert.equal(res.body.channels.sms, '0917*****67');
    assert.deepEqual(fake.writes, []);
    const held = await redis.get('signup_2fa:held@example.com');
    assert.ok(held?.passwordHash?.startsWith('scrypt:'));
    assert.equal(held.password, undefined);
  });
});

describe('POST /auth/signup/send-code', () => {
  test('sends the held code to the channel the customer chose, and writes nothing', async () => {
    assert.equal((await post('/auth/signup/initiate', newGuest('choose@example.com'))).status, 200);
    const byEmail = await post('/auth/signup/send-code', { email: 'choose@example.com', channel: 'email' });
    assert.equal(byEmail.status, 200);
    assert.equal(byEmail.body.channel, 'email');
    assert.deepEqual(fake.writes, []);
  });

  test('refuses a text when no mobile number was entered', async () => {
    assert.equal((await post('/auth/signup/initiate', { ...newGuest('nophone@example.com'), phone: '' })).status, 200);
    const res = await post('/auth/signup/send-code', { email: 'nophone@example.com', channel: 'sms' });
    assert.equal(res.status, 400);
  });
});

describe('POST /auth/signup/confirm-2fa', () => {
  const holdSignUp = async (email, password = 'LongEnough1') => {
    const { hashPassword } = await import('../src/lib/passwords.js');
    await redis.set(`signup_2fa:${email}`, {
      code: '246810',
      email,
      passwordHash: hashPassword(password),
      profile: {
        username: 'newresident',
        first_name: 'Nia',
        middle_name: '',
        last_name: 'Resident',
        full_name: 'Nia Resident',
        phone: '',
        address: '',
        city: '',
        emergency_contact: '',
        provider: 'email',
      },
      attempts: 0,
      createdAt: Date.now(),
      expiresAt: Date.now() + 600000,
    }, 600);
  };

  test('creates the account only after the code and the password both match, and never sends the password back', async () => {
    await holdSignUp('newresident@example.com');
    const res = await post('/auth/signup/confirm-2fa', { email: 'newresident@example.com', code: '246810', password: 'LongEnough1' });
    assert.equal(res.status, 201);
    assert.equal(res.body.finalized, true);
    assert.equal(JSON.stringify(res.body).includes('LongEnough1'), false);
    assert.ok(fake.writes.includes('createUser:newresident@example.com'));
    assert.ok(fake.writes.includes('profiles.upsert'));
    assert.equal(await redis.get('signup_2fa:newresident@example.com'), null);
  });

  test('refuses the wrong password and creates nothing', async () => {
    await holdSignUp('wrongpass@example.com');
    const res = await post('/auth/signup/confirm-2fa', { email: 'wrongpass@example.com', code: '246810', password: 'SomethingElse1' });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /password does not match/);
    assert.deepEqual(fake.writes, []);
    assert.ok(await redis.get('signup_2fa:wrongpass@example.com'));
  });

  test('refuses a code after the 10-minute window and creates nothing', async () => {
    const email = 'late@example.com';
    await holdSignUp(email);
    const held = await redis.get(`signup_2fa:${email}`);
    await redis.set(`signup_2fa:${email}`, { ...held, expiresAt: Date.now() - 1000 }, 600);
    const res = await post('/auth/signup/confirm-2fa', { email, code: '246810', password: 'LongEnough1' });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /expired/);
    assert.deepEqual(fake.writes, []);
  });

  test('removes the held sign-up after the fifth wrong code and creates nothing', async () => {
    const email = 'guessing@example.com';
    await holdSignUp(email);
    const held = await redis.get(`signup_2fa:${email}`);
    await redis.set(`signup_2fa:${email}`, { ...held, attempts: 4 }, 600);
    const res = await post('/auth/signup/confirm-2fa', { email, code: '000000', password: 'LongEnough1' });
    assert.equal(res.status, 429);
    assert.match(res.body.message, /Too many/);
    assert.deepEqual(fake.writes, []);
    assert.equal(await redis.get(`signup_2fa:${email}`), null);
  });
});

describe('POST /auth/signup/expire-unconfirmed', () => {
  test('clears the held sign-up and creates nothing', async () => {
    const { hashPassword } = await import('../src/lib/passwords.js');
    await redis.set('signup_2fa:cancel@example.com', { code: '246810', email: 'cancel@example.com', passwordHash: hashPassword('LongEnough1'), profile: {}, attempts: 0, createdAt: Date.now(), expiresAt: Date.now() + 600000 }, 600);
    const res = await post('/auth/signup/expire-unconfirmed', { email: 'cancel@example.com' });
    assert.equal(res.status, 200);
    assert.equal(res.body.removed, true);
    assert.equal(await redis.get('signup_2fa:cancel@example.com'), null);
    assert.deepEqual(fake.writes, []);
  });
});

describe('POST /auth/google', () => {
  test('is retired: an email in the request gets no session and changes nothing', async () => {
    fake.rows.customers = [{ id: 'c-victim', email: 'victim@example.com', full_name: 'Victim Guest' }];
    for (const path of ['/auth/google', '/auth/client/google']) {
      const res = await post(path, { email: 'victim@example.com', name: 'Anyone at all' });
      assert.equal(res.status, 410, path);
      assert.equal(res.body.session, undefined, path);
      assert.equal(res.body.token, undefined, path);
    }
    assert.deepEqual(fake.writes, []);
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

describe('POST /auth/reset-password', () => {
  const resetBody = (email, code) => ({ email, code, new_password: 'NewPassw0rd' });
  const saveCode = (email, code) =>
    redis.set(`recovery:${email}`, { code, userId: null, email, attempts: 0, createdAt: Date.now() }, 900);

  test('finds a guest far down the sign-in user list and changes the password', async () => {
    fake.users = Array.from({ length: 2500 }, (_, i) => ({ id: `user-${i}`, email: `person${i}@example.com` }));
    fake.rows.customers = [{ id: 'user-2250', email: 'person2250@example.com' }];
    await saveCode('person2250@example.com', '654321');

    const res = await post('/auth/reset-password', resetBody('person2250@example.com', '654321'));
    assert.equal(res.status, 200);
    assert.match(res.body.message, /successfully reset/);
    assert.ok(fake.writes.includes('updateUserById:user-2250'));
    assert.ok(fake.writes.includes('customers.update'));
    assert.equal(await redis.get('recovery:person2250@example.com'), null);
  });

  test('counts wrong codes: the fifth retires the code and the right one no longer works', async () => {
    fake.users = [{ id: 'user-1', email: 'guarded@example.com' }];
    await saveCode('guarded@example.com', '111111');

    const statuses = [];
    for (let i = 0; i < 5; i += 1) {
      statuses.push((await post('/auth/reset-password', resetBody('guarded@example.com', `00000${i}`))).status);
    }
    assert.deepEqual(statuses, [400, 400, 400, 400, 429]);

    const right = await post('/auth/reset-password', resetBody('guarded@example.com', '111111'));
    assert.equal(right.status, 429);
    assert.deepEqual(fake.writes.filter((write) => !write.startsWith('audit_logs')), []);
  });

  test('keeps the code and answers an error when the sign-in service cannot be changed', async () => {
    fake.users = [{ id: 'user-9', email: 'unlucky@example.com' }];
    fake.failAuthUpdate = true;
    await saveCode('unlucky@example.com', '222222');

    const res = await post('/auth/reset-password', resetBody('unlucky@example.com', '222222'));
    assert.equal(res.status, 503);
    assert.notEqual(await redis.get('recovery:unlucky@example.com'), null);
  });

  test('answers 404 for an address with no account, even with a valid code on file', async () => {
    await saveCode('ghost@example.com', '333333');
    const res = await post('/auth/reset-password', resetBody('ghost@example.com', '333333'));
    assert.equal(res.status, 404);
    assert.deepEqual(fake.writes, []);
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
