import { env } from '../config/env.js';

const HTTPSMS_SEND_URL = 'https://api.httpsms.com/v1/messages/send';

export function toE164(number) {
  const digits = String(number ?? '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits;
  if (digits.startsWith('63')) return `+${digits}`;
  if (digits.startsWith('0')) return `+63${digits.slice(1)}`;
  if (digits.length === 10 && digits.startsWith('9')) return `+63${digits}`;
  return digits;
}

export async function sendViaHttpSms({ to, body }, {
  apiKey = env.HTTPSMS_API_KEY,
  from = env.HTTPSMS_FROM,
  fetchImpl = fetch,
} = {}) {
  const response = await fetchImpl(HTTPSMS_SEND_URL, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({ from: toE164(from), to: toE164(to), content: body }),
    signal: AbortSignal.timeout(15000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const reason = typeof payload?.message === 'string' ? payload.message.slice(0, 200) : response.statusText;
    throw new Error(`httpSMS rejected the text (HTTP ${response.status}): ${reason}`);
  }
  return { id: payload?.data?.id ?? null };
}
