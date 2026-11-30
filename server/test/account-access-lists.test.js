import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {
  BLOCKED_BOOKING_MESSAGE,
  BLOCKED_SIGN_IN_MESSAGE,
  BLOCKED_SIGN_UP_MESSAGE,
  buildEntryRow,
  canonicalPhone,
  describeAccount,
  entryMatches,
  isMissingTableError,
  isRegularUserRole,
  toEntryView,
} from '../src/lib/accessListRules.js';
import { createAuthSendGuard, normalizeEmailKey, SHARED_LIMITS } from '../src/lib/authSendGuard.js';
import { RECOVERY_REPLY_TEXT } from '../src/lib/recoveryRequest.js';

const SECOND = 1000;
const HOUR = 60 * 60 * 1000;

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, tick: (ms) => { t += ms; } };
}

const BLOCKED_ROW = {
  id: 'entry-1',
  list_name: 'blocklist',
  user_id: 'u-blocked',
  email: 'blocked@example.com',
  email_key: 'blocked@example.com',
  phone: '09170000001',
  full_name: 'Blocked Guest',
  added_by: 'Front Desk',
  added_at: '2026-11-01T00:00:00Z',
};

const ANA_PROFILE = { id: 'u-ana', email: 'ana@example.com', full_name: 'Ana Cruz', phone: '09171234567', role: 'customer' };

describe('phone numbers and emails are compared in one form', () => {
  test('a mobile number matches however it is written', () => {
    assert.equal(canonicalPhone('+63 917 123 4567'), '09171234567');
    assert.equal(canonicalPhone('0917-123-4567'), '09171234567');
    assert.equal(canonicalPhone(''), '');
  });

  test('Gmail dots and plus tags do not make a second entry', () => {
    assert.equal(entryMatches({ email_key: normalizeEmailKey('ab@gmail.com') }, { email: 'A.B+promo@GoogleMail.com' }), true);
  });
});

describe('a list entry matches the account it was added for', () => {
  const row = { user_id: 'u-ana', email_key: 'ana@example.com', phone: '09171234567' };

  test('sign-in matches on the account id or the email, not on a shared mobile number', () => {
    assert.equal(entryMatches(row, { userId: 'u-ana', email: 'changed@example.com' }), true);
    assert.equal(entryMatches(row, { email: 'ANA@example.com' }), true);
    assert.equal(entryMatches(row, { userId: 'u-family', email: 'family@example.com' }), false);
  });

  test('sign-up matches on the email or the mobile number, in any written form', () => {
    assert.equal(entryMatches(row, { email: 'new@example.com', phone: '+639171234567' }), true);
    assert.equal(entryMatches(row, { email: 'new@example.com', phone: '09170000000' }), false);
  });
});

describe('only regular user accounts can be listed', () => {
  test('customers and accounts with no role count; staff and administrators do not', () => {
    for (const role of [undefined, null, '', 'customer']) {
      assert.equal(isRegularUserRole(role), true, `role ${role}`);
    }
    for (const role of ['administrator', 'admin', 'staff', 'receptionist', 'front_desk', 'accounting']) {
      assert.equal(isRegularUserRole(role), false, `role ${role}`);
    }
  });

  test('an account with a staff record or an administrator role is not regular', () => {
    assert.equal(describeAccount({ employee: { id: 'e-1' }, profile: { id: 'u-2', role: 'customer' } }, 'x@example.com').regular, false);
    assert.equal(describeAccount({ profile: { id: 'u-3', role: 'administrator' } }, 'owner@example.com').regular, false);
  });

  test('reads a guest account as stored, and finds nothing for an unknown address', () => {
    assert.deepEqual(
      describeAccount({ profile: { id: 'u-ana', email: 'Ana@Example.com', full_name: 'Ana Cruz', phone: '+639171234567', role: 'customer' } }, 'ana@example.com'),
      { userId: 'u-ana', email: 'ana@example.com', name: 'Ana Cruz', phone: '+639171234567', regular: true },
    );
    assert.equal(describeAccount({ profile: null, customer: null, authUser: null, local: null, employee: null }, 'nobody@example.com'), null);
  });
});

describe('list rows', () => {
  test('a new entry is stored in the form the checks read', () => {
    assert.deepEqual(
      buildEntryRow({
        list: 'blocklist',
        account: { userId: 'u-ana', email: 'ana@example.com', name: 'Ana Cruz', phone: '+639171234567' },
        addedBy: 'Front Desk',
      }),
      {
        list_name: 'blocklist',
        user_id: 'u-ana',
        email: 'ana@example.com',
        email_key: 'ana@example.com',
        phone: '09171234567',
        full_name: 'Ana Cruz',
        added_by: 'Front Desk',
      },
    );
  });

  test('an entry is shown with plain fields', () => {
    assert.deepEqual(
      toEntryView({
        id: 'entry-1',
        list_name: 'whitelist',
        user_id: 'u-ana',
        email: 'ana@example.com',
        phone: '09171234567',
        full_name: 'Ana Cruz',
        added_by: '',
        added_at: '2026-11-30T00:00:00Z',
      }),
      {
        id: 'entry-1',
        list: 'whitelist',
        user_id: 'u-ana',
        email: 'ana@example.com',
        phone: '09171234567',
        full_name: 'Ana Cruz',
        added_at: '2026-11-30T00:00:00Z',
        added_by: '',
      },
    );
  });

  test('only the missing-table codes count as a missing table', () => {
    assert.equal(isMissingTableError({ code: '42P01' }), true);
    assert.equal(isMissingTableError({ code: 'PGRST205' }), true);
    assert.equal(isMissingTableError({ code: '23505' }), false);
    assert.equal(isMissingTableError(undefined), false);
  });
});

const DASHES = [String.fromCharCode(0x2013), String.fromCharCode(0x2014)];

describe('the messages guests see', () => {
  test('say what to do, in plain words', () => {
    for (const text of [BLOCKED_SIGN_IN_MESSAGE, BLOCKED_SIGN_UP_MESSAGE, BLOCKED_BOOKING_MESSAGE]) {
      assert.match(text, /front desk\.$/);
      assert.doesNotMatch(text, /database|table|token|supabase|server|endpoint|\bAPI\b/i);
      assert.equal(DASHES.some((dash) => text.includes(dash)), false);
    }
  });
});

describe('whitelisted senders are exempt from the automatic limits', () => {
  test('skip the per-address, per-visitor and cooldown limits', () => {
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now });
    for (let i = 0; i < 8; i += 1) {
      assert.equal(guard.consume({ kind: 'login-code', email: 'vip@example.com', ip: '10.0.0.9', exempt: true }).allowed, true);
    }
  });

  test('still count toward the resort-wide cap, so one address cannot use up the mail for everyone', () => {
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now, shared: { ...SHARED_LIMITS, global: [{ max: 3, windowMs: HOUR }] } });
    for (let i = 0; i < 3; i += 1) {
      assert.equal(guard.consume({ kind: 'login-code', email: 'vip@example.com', ip: '10.0.0.9', exempt: true }).allowed, true);
    }
    const next = guard.consume({ kind: 'login-code', email: 'guest@example.com', ip: '10.0.0.1' });
    assert.equal(next.allowed, false);
    assert.equal(next.reason, 'global');
  });

  test('a whitelisted mobile number is not held to the text limit', () => {
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now });
    for (let i = 0; i < 5; i += 1) {
      assert.equal(guard.consumePhone({ phone: '09171234567', exempt: true }).allowed, true);
    }
    for (let i = 0; i < 3; i += 1) {
      assert.equal(guard.consumePhone({ phone: '09170000002' }).allowed, true);
    }
    assert.equal(guard.consumePhone({ phone: '09170000002' }).allowed, false);
  });

  test('everyone else keeps every limit', () => {
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now });
    assert.equal(guard.consume({ kind: 'login-code', email: 'guest@example.com', ip: '10.0.0.1' }).allowed, true);
    c.tick(5 * SECOND);
    assert.equal(guard.consume({ kind: 'login-code', email: 'guest@example.com', ip: '10.0.0.1' }).reason, 'cooldown');
  });
});

// The database is replaced by an in-memory stand-in so nothing leaves this machine. Only requests that stop
// before any mail or text message would be sent are made.
const fake = { rows: {}, users: [], passwords: {}, failures: {}, writes: [] };

function likeMatch(value, pattern) {
  const text = String(value ?? '').toLowerCase();
  const needle = String(pattern).toLowerCase();
  if (needle.startsWith('%') && needle.endsWith('%')) return text.includes(needle.slice(1, -1));
  return text === needle;
}

function fakeFrom(table) {
  const filters = [];
  let writeOp = null;
  const rowsNow = () => (fake.rows[table] || []).filter((row) => filters.every((test) => test(row)));
  const outcome = () => {
    if (fake.failures[table]) return { data: null, error: fake.failures[table] };
    if (writeOp?.kind === 'insert') {
      const existing = (fake.rows[table] || []).find((row) => row.list_name === writeOp.row.list_name && row.email_key === writeOp.row.email_key);
      if (existing) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
      const saved = { id: `row-${(fake.rows[table] || []).length + 1}`, added_at: '2026-11-30T00:00:00Z', ...writeOp.row };
      fake.rows[table] = [...(fake.rows[table] || []), saved];
      fake.writes.push(`${table}.insert`);
      return { data: saved, error: null };
    }
    if (writeOp?.kind === 'delete') {
      const targets = rowsNow();
      fake.rows[table] = (fake.rows[table] || []).filter((row) => !targets.includes(row));
      fake.writes.push(`${table}.delete`);
      return { data: targets, error: null };
    }
    return { data: rowsNow(), error: null };
  };
  const single = async () => {
    const out = outcome();
    return { data: Array.isArray(out.data) ? (out.data[0] ?? null) : out.data, error: out.error };
  };
  const chain = {
    select: () => chain,
    eq: (column, value) => {
      filters.push((row) => String(row[column] ?? '').toLowerCase() === String(value).toLowerCase());
      return chain;
    },
    ilike: (column, pattern) => {
      filters.push((row) => likeMatch(row[column], pattern));
      return chain;
    },
    or: () => chain,
    in: () => chain,
    is: () => chain,
    order: () => chain,
    limit: () => chain,
    insert: (row) => {
      writeOp = { kind: 'insert', row };
      return chain;
    },
    delete: () => {
      writeOp = { kind: 'delete' };
      return chain;
    },
    maybeSingle: single,
    single,
    then: (resolve, reject) => Promise.resolve(outcome()).then(resolve, reject),
  };
  return chain;
}

let server;
let base;
let admin;
let authSendGuard;

before(async () => {
  ({ admin } = await import('../src/lib/supabase.js'));
  ({ authSendGuard } = await import('../src/lib/authSendGuard.js'));
  const { default: authRouter } = await import('../src/routes/auth.routes.js');
  const { errorHandler } = await import('../src/middleware/errors.js');

  admin.from = fakeFrom;
  admin.auth.admin.listUsers = async () => ({ data: { users: fake.users }, error: null });
  admin.auth.admin.deleteUser = async () => ({ data: null, error: null });
  admin.auth.signInWithOtp = async () => ({ error: { message: 'disabled in tests' } });
  admin.auth.verifyOtp = async () => ({ data: null, error: { message: 'invalid token' } });
  admin.auth.signInWithPassword = async ({ email, password }) => {
    if (fake.passwords[email] !== password) return { data: null, error: { message: 'Invalid login credentials' } };
    const user = { id: `auth-${email}`, email, user_metadata: {} };
    return { data: { user, session: { access_token: 'test-access', token_type: 'bearer', expires_in: 3600, refresh_token: 'test-refresh', user } }, error: null };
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
  fake.rows = {};
  fake.users = [];
  fake.passwords = {};
  fake.failures = {};
  fake.writes = [];
  authSendGuard.reset();
});

const post = async (path, body) => {
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

const newGuest = (email) => ({ email, password: 'LongEnough1', first_name: 'Eve', last_name: 'Guest', phone: '09171234567' });

describe('blocked accounts over HTTP', () => {
  test('a blocked account cannot sign in, and is told so in plain words', async () => {
    fake.passwords['blocked@example.com'] = 'LongEnough1';
    fake.rows.account_access_entries = [BLOCKED_ROW];
    const res = await post('/auth/login', { email: 'blocked@example.com', password: 'LongEnough1' });
    assert.equal(res.status, 403);
    assert.equal(res.body.message, BLOCKED_SIGN_IN_MESSAGE);
    assert.equal(res.body.session, undefined);
  });

  test('an account that is not on the blocklist still signs in', async () => {
    fake.passwords['ana@example.com'] = 'LongEnough1';
    fake.rows.account_access_entries = [BLOCKED_ROW];
    const res = await post('/auth/login', { email: 'ana@example.com', password: 'LongEnough1' });
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
  });

  test('a blocked account cannot ask for a sign-in code or use one', async () => {
    fake.rows.account_access_entries = [BLOCKED_ROW];
    const asked = await post('/auth/otp/send', { email: 'blocked@example.com' });
    assert.equal(asked.status, 403);
    assert.equal(asked.body.message, BLOCKED_SIGN_IN_MESSAGE);
    const used = await post('/auth/otp/verify', { email: 'blocked@example.com', code: '123456' });
    assert.equal(used.status, 403);
  });

  test('a blocked email or mobile number cannot start a new account', async () => {
    fake.rows.account_access_entries = [BLOCKED_ROW];
    const byEmail = await post('/auth/signup/initiate', newGuest('blocked@example.com'));
    assert.equal(byEmail.status, 403);
    assert.equal(byEmail.body.message, BLOCKED_SIGN_UP_MESSAGE);
    const byPhone = await post('/auth/signup/initiate', { ...newGuest('new.guest@example.com'), phone: '09170000001' });
    assert.equal(byPhone.status, 403);
    assert.equal(byPhone.body.message, BLOCKED_SIGN_UP_MESSAGE);
  });

  test('a guest who is not on the blocklist can still start a sign-up', async () => {
    fake.rows.account_access_entries = [BLOCKED_ROW];
    const res = await post('/auth/signup/initiate', newGuest('new.guest@example.com'));
    assert.equal(res.status, 200);
  });

  test('a blocked account is not sent a recovery code, and gets the same reply as any address', async () => {
    fake.rows.account_access_entries = [BLOCKED_ROW];
    const res = await post('/auth/forgot-password', { email: 'blocked@example.com' });
    assert.equal(res.status, 200);
    assert.equal(res.body.message, RECOVERY_REPLY_TEXT);
    assert.equal(res.body.otp_preview, undefined);
  });

  test('while the lists table is not set up, nobody is locked out by it', async () => {
    fake.passwords['ana@example.com'] = 'LongEnough1';
    fake.failures.account_access_entries = { code: '42P01', message: 'relation "public.account_access_entries" does not exist' };
    const res = await post('/auth/login', { email: 'ana@example.com', password: 'LongEnough1' });
    assert.equal(res.status, 200);
  });

  test('when the check cannot run, sign-in is refused rather than let through', async () => {
    fake.passwords['ana@example.com'] = 'LongEnough1';
    fake.failures.account_access_entries = { code: '57014', message: 'canceling statement due to statement timeout' };
    const res = await post('/auth/login', { email: 'ana@example.com', password: 'LongEnough1' });
    assert.equal(res.status, 503);
    assert.equal(res.body.session, undefined);
  });
});

describe('the admin search and list changes', () => {
  const loadAccessLists = () => import('../src/lib/accessLists.js');
  const actor = { id: 'admin-1', full_name: 'Front Desk Admin', role: 'administrator' };

  test('the search lists customer accounts only, with their list status', async () => {
    fake.rows.profiles = [
      ANA_PROFILE,
      { id: 'u-staff', email: 'staff@example.com', full_name: 'Staff Member', phone: '', role: 'receptionist' },
      { id: 'u-owner', email: 'owner@example.com', full_name: 'Owner', phone: '', role: 'administrator' },
    ];
    fake.rows.customers = [{ id: 'u-ana', email: 'ana@example.com', full_name: 'Ana Cruz', phone: '09171234567' }];
    fake.rows.employee_accounts = [{ email: 'staff@example.com' }];
    fake.rows.account_access_entries = [{ ...BLOCKED_ROW, id: 'entry-2', list_name: 'blocklist', user_id: 'u-ana', email: 'ana@example.com', email_key: 'ana@example.com', phone: '09171234567', full_name: 'Ana Cruz' }];
    const { searchRegularAccounts: search } = await loadAccessLists();
    assert.deepEqual(await search('example.com'), [
      { user_id: 'u-ana', email: 'ana@example.com', full_name: 'Ana Cruz', phone: '09171234567', on_whitelist: false, on_blocklist: true },
    ]);
    assert.deepEqual(await search('a'), []);
  });

  test('a customer is added once, and a second add to the same list is refused', async () => {
    fake.rows.profiles = [ANA_PROFILE];
    fake.rows.customers = [{ id: 'u-ana', email: 'ana@example.com', full_name: 'Ana Cruz', phone: '09171234567' }];
    const { addEntry: add } = await loadAccessLists();
    const entry = await add({ list: 'blocklist', email: 'ana@example.com', actor });
    assert.equal(entry.list, 'blocklist');
    assert.equal(entry.email, 'ana@example.com');
    assert.equal(entry.added_by, 'Front Desk Admin');
    await assert.rejects(add({ list: 'blocklist', email: 'ana@example.com', actor }), (err) => err.status === 409);
  });

  test('staff accounts cannot be added to either list', async () => {
    fake.rows.profiles = [{ id: 'u-staff', email: 'staff@example.com', full_name: 'Staff Member', phone: '', role: 'receptionist' }];
    fake.rows.employee_accounts = [{ id: 'e-1', email: 'staff@example.com', employee_id: 'E-1' }];
    const { addEntry: add } = await loadAccessLists();
    await assert.rejects(add({ list: 'whitelist', email: 'staff@example.com', actor }), (err) => err.status === 422);
  });

  test('a removed entry is gone, and removing it again finds nothing', async () => {
    fake.rows.account_access_entries = [BLOCKED_ROW];
    const { removeEntry: remove } = await loadAccessLists();
    assert.deepEqual(await remove({ list: 'blocklist', id: 'entry-1', actor }), { removed: true });
    await assert.rejects(remove({ list: 'blocklist', id: 'entry-1', actor }), (err) => err.status === 404);
  });
});
