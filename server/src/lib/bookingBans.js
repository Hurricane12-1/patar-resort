import { ApiError } from '../middleware/errors.js';
import { getSystemAdminClient } from './supabase.js';
import { logAuditEvent } from './auditLogger.js';

export const BAN_THRESHOLD = 3;
export const UNPAID_STRIKE_REASON = 'Reserved a room and did not pay the downpayment in time';
export const BOOKING_BANNED_MESSAGE = 'Online booking is not available on this account. Please contact the front desk.';
const SYSTEM_ACTOR = { id: null, full_name: 'Automatic booking rule', role: 'system' };

// Strikes count only after the latest lift, so lifting a ban starts the count again from zero.
export function strikesSinceFloor(strikeTimesMs, floorMs = 0) {
  return strikeTimesMs.filter((time) => time > floorMs).length;
}

export function reachesBanThreshold(count) {
  return count >= BAN_THRESHOLD;
}

function actorName(actor) {
  return actor?.full_name || actor?.email || 'Administrator';
}

async function readActiveBan(client, userId) {
  const { data, error } = await client
    .from('booking_bans')
    .select('user_id, banned_at, reason, lifted_at')
    .eq('user_id', userId)
    .is('lifted_at', null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function countStrikes(client, userId) {
  const { data: ban, error: banError } = await client
    .from('booking_bans')
    .select('lifted_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (banError) throw new Error(banError.message);
  const floorMs = ban?.lifted_at ? Date.parse(ban.lifted_at) : 0;

  const { data, error } = await client.from('booking_strikes').select('created_at').eq('user_id', userId);
  if (error) throw new Error(error.message);
  return strikesSinceFloor((data ?? []).map((row) => Date.parse(row.created_at)), floorMs);
}

async function writeBan(client, userId, reason) {
  const { error } = await client.from('booking_bans').upsert(
    { user_id: userId, banned_at: new Date().toISOString(), reason, lifted_at: null, lifted_by: null },
    { onConflict: 'user_id' }
  );
  if (error) throw new Error(error.message);
}

// Runs after every strike. Bans the account when the count reaches the threshold and it is not already banned.
async function applyThreshold(client, userId, actor) {
  const strikes = await countStrikes(client, userId);
  const active = await readActiveBan(client, userId);
  if (!active && reachesBanThreshold(strikes)) {
    await writeBan(client, userId, `Reached ${BAN_THRESHOLD} booking strikes`);
    await logAuditEvent({
      actor,
      action: 'BOOKING_BANNED',
      resourceType: 'customer',
      resourceId: userId,
      details: { strikes, automatic: true },
    });
    return { strikes, banned: true };
  }
  return { strikes, banned: Boolean(active) };
}

// Called when a reserved booking expires unpaid. The reference makes one expired booking count once.
export async function recordUnpaidStrike({ userId, reference }) {
  const client = await getSystemAdminClient();
  const { error } = await client.from('booking_strikes').insert({
    user_id: userId,
    reason: UNPAID_STRIKE_REASON,
    source: 'unpaid_booking',
    reference,
  });
  if (error && error.code !== '23505') throw new Error(error.message);
  return applyThreshold(client, userId, SYSTEM_ACTOR);
}

export async function isBanned(userId) {
  const client = await getSystemAdminClient();
  return Boolean(await readActiveBan(client, userId));
}

export async function assertNotBanned(userId) {
  if (await isBanned(userId)) {
    throw new ApiError(403, BOOKING_BANNED_MESSAGE, { code: 'BOOKING_BANNED' });
  }
}

export async function listBookingStatus() {
  const client = await getSystemAdminClient();
  const [bansRes, strikesRes] = await Promise.all([
    client.from('booking_bans').select('user_id, banned_at, reason, lifted_at'),
    client.from('booking_strikes').select('user_id, created_at').limit(5000),
  ]);
  if (bansRes.error) throw new ApiError(500, bansRes.error.message);
  if (strikesRes.error) throw new ApiError(500, strikesRes.error.message);

  const bans = new Map((bansRes.data ?? []).map((ban) => [ban.user_id, ban]));
  const strikeTimes = new Map();
  for (const row of strikesRes.data ?? []) {
    const list = strikeTimes.get(row.user_id) ?? [];
    list.push(Date.parse(row.created_at));
    strikeTimes.set(row.user_id, list);
  }

  const userIds = new Set([...bans.keys(), ...strikeTimes.keys()]);
  return [...userIds]
    .map((userId) => {
      const ban = bans.get(userId);
      const floorMs = ban?.lifted_at ? Date.parse(ban.lifted_at) : 0;
      const banned = Boolean(ban && !ban.lifted_at);
      return {
        user_id: userId,
        strikes: strikesSinceFloor(strikeTimes.get(userId) ?? [], floorMs),
        banned,
        banned_at: banned ? ban.banned_at : null,
        ban_reason: banned ? ban.reason : null,
      };
    })
    .sort((a, b) => Number(b.banned) - Number(a.banned) || b.strikes - a.strikes);
}

export async function addAdminStrike({ userId, reason, actor }) {
  const client = await getSystemAdminClient();
  const { error } = await client.from('booking_strikes').insert({
    user_id: userId,
    reason,
    source: 'admin',
    added_by: actorName(actor),
  });
  if (error) throw new ApiError(500, error.message);

  const result = await applyThreshold(client, userId, actor);
  await logAuditEvent({
    actor,
    action: 'BOOKING_STRIKE_ADDED',
    resourceType: 'customer',
    resourceId: userId,
    details: { reason, strikes: result.strikes, banned: result.banned },
  });
  return result;
}

export async function banBooking({ userId, reason, actor }) {
  const client = await getSystemAdminClient();
  await writeBan(client, userId, reason);
  await logAuditEvent({
    actor,
    action: 'BOOKING_BAN_SET',
    resourceType: 'customer',
    resourceId: userId,
    details: { reason },
  });
  return { banned: true };
}

export async function liftBooking({ userId, actor }) {
  const client = await getSystemAdminClient();
  const active = await readActiveBan(client, userId);
  if (!active) throw new ApiError(404, 'This account has no active booking ban.');

  const { error } = await client
    .from('booking_bans')
    .update({ lifted_at: new Date().toISOString(), lifted_by: actorName(actor) })
    .eq('user_id', userId)
    .is('lifted_at', null);
  if (error) throw new ApiError(500, error.message);

  await logAuditEvent({
    actor,
    action: 'BOOKING_BAN_LIFTED',
    resourceType: 'customer',
    resourceId: userId,
    details: {},
  });
  return { banned: false };
}
