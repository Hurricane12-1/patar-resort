import twilioPkg from 'twilio';
import { env, smsEnabled, httpsmsEnabled } from '../config/env.js';
import { sendViaHttpSms } from './httpsms.js';
import { admin } from './supabase.js';
import { insertNotification } from './notifications.js';

const client = smsEnabled ? twilioPkg(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN) : null;

// Sends a sign-up code by text and throws on failure, so the caller can tell the customer.
export async function sendSignupText({ toPhone, body }) {
  if (httpsmsEnabled) return sendViaHttpSms({ to: toPhone, body });
  if (client) return client.messages.create({ to: toPhone, from: env.TWILIO_FROM, body });
  console.log(`[sms:dev] → ${toPhone}: ${body}`);
  return { simulated: true };
}

// Pass record: false for one-time codes, so the code is sent but never written to the notifications table.
export async function pingSMS({ profileId, reservationId = null, toPhone, body, record = true }) {
  if (!toPhone) return null;
  let note = null;
  if (record) {
    try {
      note = await insertNotification({
        userId: profileId,
        title: 'SMS to guest',
        body,
        type: 'sms',
        channel: 'sms',
        status: 'sent',
        reservationId,
        toPhone,
      });
    } catch (e) {
      console.warn('[sms] Could not log the message:', e.message);
    }
    if (!note) return null;
  }

  if (httpsmsEnabled) {
    try {
      const sent = await sendViaHttpSms({ to: toPhone, body });
      if (note) {
        await admin.from('notifications')
          .update({ status: 'sent', payload: { ...(note.payload || {}), provider: 'httpsms', provider_id: sent.id, sent_at: new Date().toISOString() } })
          .eq('id', note.id);
      }
    } catch (e) {
      console.error('SMS failed:', e.message);
      if (note) await admin.from('notifications').update({ status: 'failed' }).eq('id', note.id);
    }
    return note;
  }

  if (!client) { console.log(`[sms:dev] → ${toPhone}: ${body}`); return note; }
  try {
    const msg = await client.messages.create({
      to: toPhone, from: env.TWILIO_FROM, body,
      statusCallback: env.PUBLIC_API_URL ? `${env.PUBLIC_API_URL}/api/webhooks/sms/status` : undefined,
    });
    if (note) {
      await admin.from('notifications')
        .update({ status: 'sent', payload: { ...(note.payload || {}), provider_sid: msg.sid, sent_at: new Date().toISOString() } })
        .eq('id', note.id);
    }
  } catch (e) {
    console.error('SMS failed:', e.message);
    if (note) await admin.from('notifications').update({ status: 'failed' }).eq('id', note.id);
  }
  return note;
}
