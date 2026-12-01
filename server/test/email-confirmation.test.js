import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasConfirmedEmail, signInProvidersFrom } from '../src/lib/emailConfirmation.js';

test('reads the sign-in provider and the linked providers from app metadata', () => {
  assert.deepEqual(signInProvidersFrom({ provider: 'google', providers: ['google', 'email'] }), ['google', 'email']);
  assert.deepEqual(signInProvidersFrom({ provider: 'facebook' }), ['facebook']);
});

test('ignores missing or malformed app metadata', () => {
  assert.deepEqual(signInProvidersFrom(null), []);
  assert.deepEqual(signInProvidersFrom(undefined), []);
  assert.deepEqual(signInProvidersFrom({ provider: 42, providers: 'google' }), []);
});

test('a verified account is confirmed', () => {
  assert.equal(hasConfirmedEmail({ is_verified: true }, []), true);
});

test('a Google or Facebook sign-in is confirmed without the 6-digit code', () => {
  assert.equal(hasConfirmedEmail({ is_verified: false }, ['google']), true);
  assert.equal(hasConfirmedEmail({ is_verified: null }, ['facebook']), true);
});

test('an unverified email account without Google or Facebook is not confirmed', () => {
  assert.equal(hasConfirmedEmail({ is_verified: false }, ['email']), false);
  assert.equal(hasConfirmedEmail({ is_verified: false }, undefined), false);
  assert.equal(hasConfirmedEmail(null, []), false);
});
