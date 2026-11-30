import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskEmail, maskPhone } from '../src/lib/contactMask.js';

test('masks the email name but keeps the domain', () => {
  assert.equal(maskEmail('juan@gmail.com'), 'ju***@gmail.com');
});

test('masks the phone number but keeps the first four and last two digits', () => {
  assert.equal(maskPhone('09171234567'), '0917*****67');
});
