import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  createAuthSendGuard,
  normalizeEmailKey,
  normalizePhoneKey,
  sendLimitMessage,
  SHARED_LIMITS,
} from '../src/lib/authSendGuard.js';
import { requestRecoveryCode, RECOVERY_REPLY_TEXT } from '../src/lib/recoveryRequest.js';
import { hasAccount, escapeLike } from '../src/lib/accountLookup.js';
import { clientIpFrom } from '../src/lib/chatQuota.js';
import { ApiError } from '../src/middleware/errors.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, tick: (ms) => { t += ms; } };
}

const ask = (guard, extra = {}) => guard.consume({ kind: 'recovery', email: 'guest@example.com', ip: '10.0.0.1', ...extra });

describe('message send limits', () => {
  test('lets the first request through', () => {
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now });
    assert.deepEqual(ask(guard), { allowed: true });
  });

  test('makes a second recovery request wait out the cooldown and says how long', () => {
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now });
    ask(guard);
    c.tick(10 * SECOND);
    assert.deepEqual(ask(guard), { allowed: false, reason: 'cooldown', retryAfterSeconds: 50 });
  });

  test('stops one address at 3 recovery requests per 15 minutes', () => {
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now });
    for (let i = 0; i < 3; i += 1) {
      assert.equal(ask(guard).allowed, true);
      c.tick(61 * SECOND);
    }
    c.tick(0);
    const fourth = ask(guard);
    assert.equal(fourth.allowed, false);
    assert.equal(fourth.reason, 'address');
    assert.equal(fourth.retryAfterSeconds, 900 - 183);
  });

  test('frees the address again once the window has passed', () => {
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now });
    for (let i = 0; i < 3; i += 1) {
      ask(guard);
      c.tick(61 * SECOND);
    }
    assert.equal(ask(guard).allowed, false);
    c.tick(15 * MINUTE);
    assert.equal(ask(guard).allowed, true);
  });

  test('a refused request does not use up any allowance', () => {
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now });
    ask(guard);
    for (let i = 0; i < 5; i += 1) {
      c.tick(5 * SECOND);
      assert.equal(ask(guard).allowed, false);
    }
    c.tick(61 * SECOND);
    assert.equal(ask(guard).allowed, true);
    c.tick(61 * SECOND);
    assert.equal(ask(guard).allowed, true);
  });

  test('treats dots and plus tags in a Gmail address as the same mailbox', () => {
    assert.equal(normalizeEmailKey('A.B+promo@GoogleMail.com'), 'ab@gmail.com');
    assert.equal(normalizeEmailKey('a.b@example.com'), 'a.b@example.com');
    assert.equal(normalizeEmailKey('a+x@example.com'), 'a@example.com');
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now });
    assert.equal(ask(guard, { email: 'a.b+1@gmail.com' }).allowed, true);
    c.tick(5 * SECOND);
    assert.equal(ask(guard, { email: 'ab@gmail.com' }).reason, 'cooldown');
  });

  test('does not let mixed kinds add up to more than the shared cap for one address', () => {
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now });
    const email = 'guest@example.com';
    const signup = () => guard.consume({ kind: 'signup', email, ip: '10.0.0.1' });
    for (let i = 0; i < 4; i += 1) {
      assert.equal(signup().allowed, true);
      c.tick(26 * SECOND);
    }
    assert.equal(ask(guard).allowed, true);
    c.tick(66 * SECOND);
    assert.equal(ask(guard).allowed, true);
    c.tick(66 * SECOND);
    const seventh = ask(guard);
    assert.equal(seventh.allowed, false);
    assert.equal(seventh.reason, 'address');
  });

  test('stops one visitor at 10 recovery requests per hour, even for different addresses', () => {
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now });
    for (let i = 0; i < 10; i += 1) {
      assert.equal(ask(guard, { email: `person${i}@example.com` }).allowed, true);
      c.tick(SECOND);
    }
    const eleventh = ask(guard, { email: 'person99@example.com' });
    assert.equal(eleventh.allowed, false);
    assert.equal(eleventh.reason, 'ip');
    assert.equal(eleventh.retryAfterSeconds, 3600 - 10);
  });

  test('a global cap stops everyone once too much mail has gone out', () => {
    const c = clock();
    const guard = createAuthSendGuard({
      now: c.now,
      shared: { ...SHARED_LIMITS, global: [{ max: 3, windowMs: HOUR }] },
    });
    for (let i = 0; i < 3; i += 1) {
      assert.equal(ask(guard, { email: `p${i}@example.com`, ip: `10.0.0.${i}` }).allowed, true);
    }
    const next = ask(guard, { email: 'someone-else@example.com', ip: '10.9.9.9' });
    assert.equal(next.allowed, false);
    assert.equal(next.reason, 'global');
  });

  test('the lookup kind is limited by visitor only', () => {
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now });
    for (let i = 0; i < 40; i += 1) {
      assert.equal(guard.consume({ kind: 'lookup', ip: '10.0.0.1' }).allowed, true);
    }
    assert.equal(guard.consume({ kind: 'lookup', ip: '10.0.0.1' }).allowed, false);
    assert.equal(guard.consume({ kind: 'lookup', ip: '10.0.0.2' }).allowed, true);
  });

  test('texts to one phone number are capped at 3 per hour, however the number is written', () => {
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now });
    assert.equal(normalizePhoneKey('+63 917 123 4567'), normalizePhoneKey('09171234567'));
    assert.equal(guard.consumePhone({ phone: '09171234567' }).allowed, true);
    assert.equal(guard.consumePhone({ phone: '+639171234567' }).allowed, true);
    assert.equal(guard.consumePhone({ phone: '0917-123-4567' }).allowed, true);
    const fourth = guard.consumePhone({ phone: '09171234567' });
    assert.equal(fourth.allowed, false);
    assert.equal(fourth.retryAfterSeconds, 3600);
    assert.equal(guard.consumePhone({ phone: '' }).allowed, false);
  });

  test('refuses a kind it does not know', () => {
    const guard = createAuthSendGuard();
    assert.throws(() => guard.consume({ kind: 'mystery', email: 'a@example.com' }), /Unknown message kind/);
  });

  test('keeps memory bounded and sweeps old entries', () => {
    const c = clock();
    const guard = createAuthSendGuard({ now: c.now, maxKeys: 50 });
    for (let i = 0; i < 500; i += 1) guard.consume({ kind: 'register', email: `p${i}@example.com`, ip: `10.1.${i % 250}.${i % 200}` });
    assert.ok(guard.size() <= 50);
    c.tick(25 * HOUR);
    guard.sweep();
    assert.equal(guard.size(), 0);
  });

  test('error text is plain and tells the guest how long to wait', () => {
    assert.equal(sendLimitMessage({ reason: 'cooldown', retryAfterSeconds: 25 }), 'Please wait 25 seconds before asking for another code.');
    assert.equal(sendLimitMessage({ reason: 'address', retryAfterSeconds: 717 }), 'Too many requests. Try again in 12 minutes.');
    assert.equal(sendLimitMessage({ reason: 'global', retryAfterSeconds: 3000 }), 'We cannot send codes right now. Try again in 50 minutes.');
  });
});

function recoveryDeps(overrides = {}) {
  const calls = { enforce: [], find: [], saved: [], emails: [], sms: [] };
  const deps = {
    enforce: (args) => { calls.enforce.push(args); },
    findAccount: async (email) => { calls.find.push(email); return null; },
    newCode: () => '123456',
    saveCode: async (key, value, ttl) => { calls.saved.push({ key, value, ttl }); },
    sendEmail: async (message) => { calls.emails.push(message); },
    allowSms: () => true,
    sendSms: async (message) => { calls.sms.push(message); },
    now: () => 42,
    ...overrides,
  };
  return { deps, calls };
}

const guestAccount = { userId: 'user-1', email: 'guest@example.com', name: 'Ana', phone: '09171234567' };

describe('password reset request', () => {
  test('emails a code to an address that has an account and saves it for 15 minutes', async () => {
    const { deps, calls } = recoveryDeps({ findAccount: async () => guestAccount });
    const reply = await requestRecoveryCode({ email: ' Guest@Example.com ' }, deps);
    assert.equal(reply.success, true);
    assert.deepEqual(calls.emails, [{ to: 'guest@example.com', code: '123456', name: 'Ana' }]);
    assert.equal(calls.saved[0].key, 'recovery:guest@example.com');
    assert.equal(calls.saved[0].ttl, 900);
    assert.equal(calls.saved[0].value.code, '123456');
  });

  test('sends nothing to an address with no account, and the reply is identical', async () => {
    const known = recoveryDeps({ findAccount: async () => guestAccount });
    const unknown = recoveryDeps();
    const knownReply = await requestRecoveryCode({ email: 'guest@example.com' }, known.deps);
    const unknownReply = await requestRecoveryCode({ email: 'stranger@example.com' }, unknown.deps);
    assert.deepEqual(unknownReply, knownReply);
    assert.equal(unknownReply.message, RECOVERY_REPLY_TEXT);
    assert.equal(unknown.calls.emails.length, 0);
    assert.equal(unknown.calls.saved.length, 0);
    assert.equal(unknown.calls.sms.length, 0);
  });

  test('the reply never mentions a phone number or how the code was sent', async () => {
    const { deps } = recoveryDeps({ findAccount: async () => guestAccount });
    const text = JSON.stringify(await requestRecoveryCode({ email: 'guest@example.com' }, deps));
    assert.doesNotMatch(text, /0917|\*\*\*|phone|channel|sms/i);
  });

  test('texts the phone on the account only when the phone limit allows it', async () => {
    const allowed = recoveryDeps({ findAccount: async () => guestAccount });
    await requestRecoveryCode({ email: 'guest@example.com' }, allowed.deps);
    assert.equal(allowed.calls.sms.length, 1);
    assert.equal(allowed.calls.sms[0].toPhone, '09171234567');
    assert.match(allowed.calls.sms[0].body, /123456/);

    const blocked = recoveryDeps({ findAccount: async () => guestAccount, allowSms: () => false });
    await requestRecoveryCode({ email: 'guest@example.com' }, blocked.deps);
    assert.equal(blocked.calls.sms.length, 0);
    assert.equal(blocked.calls.emails.length, 1);
  });

  test('the code text is sent without a notification record, so a failed log write cannot stop it', async () => {
    const { deps, calls } = recoveryDeps({ findAccount: async () => guestAccount });
    await requestRecoveryCode({ email: 'guest@example.com' }, deps);
    assert.equal(calls.sms[0].record, false);
  });

  test('stops at the limit before looking anyone up', async () => {
    const { deps, calls } = recoveryDeps({
      enforce: () => { throw new ApiError(429, 'Too many requests. Try again in 5 minutes.', 'SEND_LIMIT'); },
    });
    await assert.rejects(requestRecoveryCode({ email: 'guest@example.com' }, deps), (err) => err.status === 429);
    assert.equal(calls.find.length, 0);
  });

  test('counts the request under the lowercased address', async () => {
    const { deps, calls } = recoveryDeps();
    await requestRecoveryCode({ email: 'GUEST@Example.COM' }, deps);
    assert.deepEqual(calls.enforce, [{ kind: 'recovery', email: 'guest@example.com' }]);
  });

  test('a mail failure does not fail the request', async () => {
    const { deps } = recoveryDeps({
      findAccount: async () => guestAccount,
      sendEmail: async () => { throw new Error('mail server down'); },
    });
    const reply = await requestRecoveryCode({ email: 'guest@example.com' }, deps);
    assert.equal(reply.success, true);
  });
});

describe('account lookup helpers', () => {
  test('an account is anything found in any place accounts live', () => {
    assert.equal(hasAccount(null), false);
    assert.equal(hasAccount({ authUser: null, employee: null, profile: null, customer: null, local: null }), false);
    for (const place of ['authUser', 'employee', 'profile', 'customer', 'local']) {
      assert.equal(hasAccount({ authUser: null, employee: null, profile: null, customer: null, local: null, [place]: { id: 'x' } }), true, place);
    }
  });

  test('wildcard characters in an address are escaped before the lookup', () => {
    assert.equal(escapeLike('a_b%c@x.com'), 'a\\_b\\%c@x.com');
    assert.equal(escapeLike('plain@x.com'), 'plain@x.com');
  });
});

describe('visitor address', () => {
  test('uses the proxy-added entry, not the first one the sender wrote', () => {
    assert.equal(clientIpFrom({ 'x-forwarded-for': '6.6.6.6, 203.0.113.9' }, '10.0.0.1'), '203.0.113.9');
    assert.equal(clientIpFrom({ 'x-forwarded-for': '203.0.113.9' }, '10.0.0.1'), '203.0.113.9');
  });

  test('falls back to the connection address', () => {
    assert.equal(clientIpFrom({}, '::ffff:192.0.2.4'), '192.0.2.4');
    assert.equal(clientIpFrom({}, ''), 'unknown');
  });
});
