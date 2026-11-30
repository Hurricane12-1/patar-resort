import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendViaHttpSms, toE164 } from '../src/lib/httpsms.js';

test('converts Philippine mobile numbers to international format', () => {
  assert.equal(toE164('09171234567'), '+639171234567');
  assert.equal(toE164('639171234567'), '+639171234567');
  assert.equal(toE164('+63 917 123 4567'), '+639171234567');
  assert.equal(toE164('9171234567'), '+639171234567');
});

test('sends the text with the API key header and the expected body', async () => {
  const calls = [];
  const result = await sendViaHttpSms({ to: '09171234567', body: 'Your code is 123456' }, {
    apiKey: 'test-key',
    from: '+639998887777',
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ data: { id: 'msg_1' }, message: 'queued', status: 'success' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.httpsms.com/v1/messages/send');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['x-api-key'], 'test-key');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    from: '+639998887777',
    to: '+639171234567',
    content: 'Your code is 123456',
  });
  assert.equal(result.id, 'msg_1');
});

test('a rejected send throws with the status and without the API key', async () => {
  await assert.rejects(
    sendViaHttpSms({ to: '09171234567', body: 'hi' }, {
      apiKey: 'secret-key-value',
      from: '+639998887777',
      fetchImpl: async () => new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 }),
    }),
    (err) => {
      assert.match(err.message, /HTTP 401/);
      assert.doesNotMatch(err.message, /secret-key-value/);
      return true;
    },
  );
});
