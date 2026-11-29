import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { resetPasswordWithCode, RESET_DONE_TEXT, RESET_MAX_WRONG_CODES } from '../src/lib/passwordReset.js';

const KEY = 'recovery:ana@example.com';
const baseRecord = () => ({ code: '123456', attempts: 0, createdAt: 0, userId: 'u1' });
const guest = (extra = {}) => ({
  authUser: { id: 'u1' },
  authLookupFailed: false,
  employee: null,
  profile: { id: 'u1', full_name: 'Ana', phone: '09171234567' },
  customer: { id: 'u1', email: 'ana@example.com' },
  local: { id: 'u1' },
  ...extra,
});

function setup({ record = baseRecord(), account = guest(), stores = {}, lock = { locked: false }, now = 1000 } = {}) {
  const log = { saved: [], deleted: [], failures: 0, successes: 0, notified: [], audited: [], calls: [], reads: 0 };
  const deps = {
    lockout: () => lock,
    recordFailure: async () => { log.failures += 1; },
    recordSuccess: () => { log.successes += 1; },
    getCode: async () => { log.reads += 1; return record; },
    saveCode: async (key, value, ttl) => { log.saved.push({ key, value, ttl }); },
    deleteCode: async (key) => { log.deleted.push(key); },
    findAccount: async () => account,
    stores: {
      signIn: async (id, password) => { log.calls.push(['signIn', id, password]); return true; },
      customers: async (email, password) => { log.calls.push(['customers', email, password]); return true; },
      staff: async (who, password) => { log.calls.push(['staff', who, password]); return true; },
      local: (email, password) => { log.calls.push(['local', email, password]); return true; },
      ...stores,
    },
    notify: (message) => log.notified.push(message),
    audit: async (entry) => { log.audited.push(entry); },
    now: () => now,
  };
  return { deps, log };
}

const reset = (deps, code = '123456') => resetPasswordWithCode({ email: ' Ana@Example.com ', code, newPassword: 'NewPassw0rd' }, deps);
const failsWith = (status, message) => (err) => {
  assert.equal(err.status, status);
  if (message) assert.match(err.message, message);
  return true;
};

describe('password reset, right code', () => {
  test('changes the password in every place the account has one and retires the code', async () => {
    const { deps, log } = setup();
    const reply = await reset(deps);
    assert.deepEqual(reply, { success: true, message: RESET_DONE_TEXT });
    assert.deepEqual(log.calls, [
      ['signIn', 'u1', 'NewPassw0rd'],
      ['customers', 'ana@example.com', 'NewPassw0rd'],
      ['local', 'ana@example.com', 'NewPassw0rd'],
    ]);
    assert.deepEqual(log.deleted, [KEY]);
    assert.equal(log.successes, 1);
    assert.deepEqual(log.notified, [{ to: 'ana@example.com', name: 'Ana', phone: '09171234567', userId: 'u1' }]);
    assert.equal(log.audited.length, 1);
  });

  test('changes a staff password too, under the staff sign-in id', async () => {
    const account = guest({ customer: null, local: null, profile: null, employee: { auth_user_id: 'e1', full_name: 'Ben' }, authUser: { id: 'e1' } });
    const { deps, log } = setup({ account });
    await reset(deps);
    assert.deepEqual(log.calls.map((c) => c[0]), ['signIn', 'staff']);
    assert.deepEqual(log.calls[1][1], { email: 'ana@example.com', userId: 'e1' });
  });

  test('leaves alone the places the account does not have', async () => {
    const account = guest({ authUser: null, local: null, employee: null });
    const { deps, log } = setup({ account });
    await reset(deps);
    assert.deepEqual(log.calls.map((c) => c[0]), ['customers']);
  });

  test('one failed place stops the reset and keeps the code, so the old password never survives quietly', async () => {
    const { deps, log } = setup({ stores: { customers: async () => false } });
    await assert.rejects(reset(deps), failsWith(503));
    assert.deepEqual(log.deleted, []);
    assert.deepEqual(log.notified, []);
    assert.equal(log.successes, 0);
  });

  test('refuses when the sign-in list could not be searched, rather than skip it', async () => {
    const { deps, log } = setup({ account: guest({ authUser: null, authLookupFailed: true }) });
    await assert.rejects(reset(deps), failsWith(503));
    assert.deepEqual(log.calls, []);
    assert.deepEqual(log.deleted, []);
  });

  test('answers 404 when no place holds a password for the address', async () => {
    const none = { authUser: null, authLookupFailed: false, employee: null, profile: null, customer: null, local: null };
    const { deps, log } = setup({ account: none });
    await assert.rejects(reset(deps), failsWith(404));
    assert.deepEqual(log.calls, []);

    const profileOnly = setup({ account: { ...none, profile: { id: 'p1' } } });
    await assert.rejects(reset(profileOnly.deps), failsWith(404));
  });
});

describe('password reset, wrong or missing code', () => {
  test('a wrong code uses up a try, keeps the rest of the time, and changes nothing', async () => {
    const { deps, log } = setup();
    await assert.rejects(reset(deps, '000000'), failsWith(400, /4 tries left/));
    assert.equal(log.failures, 1);
    assert.equal(log.saved[0].key, KEY);
    assert.equal(log.saved[0].value.attempts, 1);
    assert.equal(log.saved[0].ttl, 899);
    assert.deepEqual(log.calls, []);
  });

  test('says "1 try" on the last try', async () => {
    const { deps } = setup({ record: { ...baseRecord(), attempts: RESET_MAX_WRONG_CODES - 2 } });
    await assert.rejects(reset(deps, '000000'), failsWith(400, /1 try left/));
  });

  test('the fifth wrong code retires the code', async () => {
    const { deps, log } = setup({ record: { ...baseRecord(), attempts: RESET_MAX_WRONG_CODES - 1 } });
    await assert.rejects(reset(deps, '000000'), failsWith(429, /Ask for a new code/));
    assert.deepEqual(log.deleted, [KEY]);
    assert.deepEqual(log.calls, []);
  });

  test('even the right code is refused once the code is gone', async () => {
    const { deps } = setup({ record: null });
    await assert.rejects(reset(deps), failsWith(400, /Invalid or expired/));
  });

  test('is refused before the code is even read while locked out', async () => {
    const { deps, log } = setup({ lock: { locked: true, remainingSeconds: 600 } });
    await assert.rejects(reset(deps), failsWith(429, /Try again in 10 minutes/));
    assert.equal(log.reads, 0);
  });

  test('compares the code ignoring spaces around it', async () => {
    const { deps, log } = setup();
    await reset(deps, ' 123456 ');
    assert.equal(log.successes, 1);
  });
});
