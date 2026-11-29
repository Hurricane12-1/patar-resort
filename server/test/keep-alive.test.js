import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startKeepAlive } from '../src/lib/keepAlive.js';

const quietLog = { info() {}, warn() {} };
const LONG_INTERVAL_MS = 60 * 60 * 1000;

test('keep-alive does nothing without a public URL', () => {
  const warnings = [];
  const result = startKeepAlive({
    baseUrl: undefined,
    log: { info() {}, warn: (message) => warnings.push(message) },
  });
  assert.equal(result, null);
  assert.equal(warnings.length, 1);
});

test('keep-alive pings the health route on the public URL', async () => {
  const requested = [];
  const { ping, timer } = startKeepAlive({
    baseUrl: 'https://example.onrender.com/',
    intervalMs: LONG_INTERVAL_MS,
    fetchImpl: async (url) => {
      requested.push(String(url));
      return new Response('{"status":"ok"}', { status: 200 });
    },
    log: quietLog,
  });
  try {
    await ping();
    assert.deepEqual(requested, ['https://example.onrender.com/health']);
  } finally {
    clearInterval(timer);
  }
});

test('a failed keep-alive ping is logged and does not throw', async () => {
  const warnings = [];
  const { ping, timer } = startKeepAlive({
    baseUrl: 'https://example.onrender.com',
    intervalMs: LONG_INTERVAL_MS,
    fetchImpl: async () => {
      throw new TypeError('fetch failed');
    },
    log: { info() {}, warn: (message) => warnings.push(message) },
  });
  try {
    await ping();
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /fetch failed/);
  } finally {
    clearInterval(timer);
  }
});

test('keep-alive pings again on every interval', async () => {
  let pings = 0;
  const { timer } = startKeepAlive({
    baseUrl: 'https://example.onrender.com',
    intervalMs: 10,
    fetchImpl: async () => {
      pings += 1;
      return new Response('', { status: 200 });
    },
    log: quietLog,
  });
  await new Promise((resolve) => setTimeout(resolve, 80));
  clearInterval(timer);
  assert.ok(pings >= 2, `expected at least 2 pings, got ${pings}`);
});
