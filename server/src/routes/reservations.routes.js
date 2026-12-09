import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { asyncH, ApiError } from '../middleware/errors.js';
import {
  authenticate,
  optionalAuth,
  requireAdmin,
  requireFinanceOrAdmin,
  requireReservationDesk,
  normalizeEmployeeRole,
  resolveEmployeeDepartment,
} from '../middleware/auth.js';
import {
  getManilaTodayISO,
  parseOfferingTags,
  calculateOfferingTotal,
  enrichReservationOffering,
  addDaysISO,
} from '../lib/offeringSpecs.js';
import {
  GUEST_CANCEL_WINDOW_MS,
  ownsReservation,
  isCancelStaff,
  evaluateCancellation,
} from '../lib/authz.js';
import { validate } from '../middleware/validate.js';
import { bookingLimiter } from '../middleware/security.js';
import { admin, getSystemAdminClient } from '../lib/supabase.js';
import { notifyStaff } from '../lib/notify.js';
import { insertNotification } from '../lib/notifications.js';
import { pingSMS } from '../lib/sms.js';
import { redis } from '../lib/redis.js';
import { logAuditEvent } from '../lib/auditLogger.js';
import { sendRefundRequestedEmail, sendRefundConfirmedEmail } from '../lib/mailer.js';
import { broadcastPayload1 } from '../socket/chatbot.js';
import { getLocalReservations, addLocalReservation, updateLocalReservation, deleteLocalReservation } from '../lib/reservationStore.js';
import { normalizePaymentStatus } from '../lib/paymentStatus.js';
import { sweepExpiredHolds, checkMonthlyBookingLimit } from '../lib/paymentHolds.js';
import { computeGuestStayTotal } from '../lib/guestStayPricing.js';
import { assertNotBanned } from '../lib/bookingBans.js';
import { assertNotBlocked } from '../lib/accessLists.js';
import { BLOCKED_BOOKING_MESSAGE } from '../lib/accessListRules.js';
import { hasConfirmedEmail } from '../lib/emailConfirmation.js';

// Refuse bookings unless the email is confirmed or the guest signed in with Google or Facebook.
const REQUIRE_VERIFIED_EMAIL_TO_BOOK = true;

const r = Router();
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function computeVerifiedPoolAddonFee(notesText = '', guests = 1) {
  const n = String(notesText || '');
  const g = Math.max(1, Number(guests) || 1);
  if (/Unlimited Pool Pass/i.test(n)) return 300 * g;
  if (/Night Pool Pass/i.test(n)) return 200 * g;
  if (/Day Pool Pass/i.test(n)) return 150 * g;
  return 0;
}

export const TWO_HOURS_MS = 2 * 60 * 60 * 1000; // 7,200,000 ms mandatory gap

// The 5-hour self-cancellation window now lives in lib/authz.js (single source of
// truth, shared with the RLS policies). Re-exported here for backward compatibility.
export { GUEST_CANCEL_WINDOW_MS };

export function normalizeTo24Hour(timeStr, defaultTime = '14:00') {
  if (!timeStr) return defaultTime;
  const clean = String(timeStr).trim();
  const ampmMatch = clean.match(/^(\d{1,2}):(\d{2})\s*([AaPp][Mm])$/i);
  if (ampmMatch) {
    let h = parseInt(ampmMatch[1], 10);
    const m = ampmMatch[2];
    const ampm = ampmMatch[3].toUpperCase();
    if (ampm === 'PM' && h < 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${m}`;
  }
  const match24 = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    return `${String(parseInt(match24[1], 10)).padStart(2, '0')}:${match24[2]}`;
  }
  return defaultTime;
}

export function extractBookingTimes(booking) {
  let cinTime = booking?.check_in_time || null;
  let coutTime = booking?.check_out_time || null;

  const notes = String(booking?.notes || '');
  const match = notes.match(/\[Check-In:\s*([0-9]{1,2}:[0-9]{2}(?:\s*[AaPp][Mm])?),\s*Check-Out:\s*([0-9]{1,2}:[0-9]{2}(?:\s*[AaPp][Mm])?)\]/i);
  if (match) {
    if (!cinTime) cinTime = match[1].trim();
    if (!coutTime) coutTime = match[2].trim();
  }
  return {
    check_in_time: normalizeTo24Hour(cinTime, '14:00'),
    check_out_time: normalizeTo24Hour(coutTime, '12:00'),
  };
}

export function parseBookingTimeMs(dateStr, timeStr = '12:00') {
  const normTime = normalizeTo24Hour(timeStr, '12:00');
  const d = new Date(`${dateStr}T${normTime}:00+08:00`);
  return d.getTime();
}

/**
 * Evaluates collision with mandatory 2-hour gap buffer.
 * Two bookings collide iff: (startA < endB + gapMs) && (startB < endA + gapMs)
 */
export function isBookingCollisionWithGap(startA, endA, startB, endB, gapMs = TWO_HOURS_MS) {
  return (startA < endB + gapMs) && (startB < endA + gapMs);
}

const createSchema = z.object({
  roomId: z.string().optional(),
  room_id: z.string().optional(),
  offering_type: z.enum(['room', 'cottage']).optional(),
  is_walk_in: z.boolean().optional(),
  check_in: dateStr,
  check_out: dateStr,
  check_in_time: z.string().max(30).optional(),
  check_out_time: z.string().max(30).optional(),
  guests: z.coerce.number().int().min(1, 'Number of guests must be at least 1').max(60, 'Maximum 60 guests allowed per booking').default(1),
  notes: z.string().max(500).default(''),
  phone: z.string().min(1, 'Mobile phone is required'),
  guest_name: z.string().optional(),
  guestName: z.string().optional(),
  guest_email: z.string().optional(),
  email: z.string().optional(),
  total_php: z.coerce.number().optional(),
  downpayment_php: z.coerce.number().optional(),
  payment_method: z.string().min(1, 'Preferred downpayment method is required'),
  payment_status: z.string().max(50).optional(),
  terms_accepted: z.boolean().optional(),
  status: z.string().max(50).optional(),
}).refine((d) => Boolean(d.roomId || d.room_id), { message: 'Room selection is required (roomId or room_id)' })
  .refine((d) => d.check_out > d.check_in, { message: 'Check-out date must be strictly after check-in date' })
  .refine((d) => {
    const name = (d.guest_name || d.guestName || '').trim();
    return name.length >= 2;
  }, { message: 'Primary guest name is required for booking manifest (minimum 2 characters)' })
  .refine((d) => {
    const raw = String(d.phone || '').replace(/\D/g, '').replace(/^63(?=\d{10})/, '0');
    return /^09\d{9}$/.test(raw);
  }, { message: 'Mobile phone must be strictly an 11-digit Philippine mobile number starting with 09 (e.g. 09171234567)' })
  .refine((d) => {
    const mail = (d.email || d.guest_email || '').trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail);
  }, { message: 'A valid email address is required for official booking voucher delivery' })
  .refine((d) => Boolean(d.payment_method && d.payment_method.trim().length > 0), { message: 'Preferred downpayment method is required' });

// Booking requires a signed-in account. `authenticate` rejects anonymous requests with 401
// before the handler runs, so a reservation can never be created without an account.
r.post('/reservations', authenticate, bookingLimiter, validate(createSchema), asyncH(async (req, res) => {
  const {
    roomId,
    room_id,
    check_in,
    check_out,
    check_in_time,
    check_out_time,
    guests,
    notes,
    phone,
    guest_name,
    guestName,
    guest_email,
    email,
    total_php: customTotal,
    downpayment_php: customDownpayment,
    payment_method,
    payment_status,
    status: customStatus,
    terms_accepted,
  } = req.body;
  const targetRoomId = roomId || room_id;

  const today = getManilaTodayISO();
  const actorRole = normalizeEmployeeRole(req.user?.role);
  const actorDept = resolveEmployeeDepartment(req.user);
  const isFrontDeskOrAdmin = actorRole === 'administrator' || actorRole === 'receptionist' || (actorRole === 'staff' && actorDept === 'front_desk');
  const isDeskStaff = isFrontDeskOrAdmin || actorRole === 'accounting';
  if (check_in < today) throw new ApiError(422, 'Check-in date cannot be in the past');
  if (REQUIRE_VERIFIED_EMAIL_TO_BOOK && !isDeskStaff && !hasConfirmedEmail(req.user, req.signInProviders)) {
    throw new ApiError(403, 'Sign in with Google or Facebook to pay.', { code: 'EMAIL_NOT_VERIFIED' });
  }
  if (!isDeskStaff) {
    await assertNotBlocked({ userId: req.user.id, email: req.user.email }, BLOCKED_BOOKING_MESSAGE);
    await assertNotBanned(req.user.id);
    await checkMonthlyBookingLimit(req.user);
  }
  await sweepExpiredHolds();

  const sysClient = await getSystemAdminClient();

  let room = null;
  try {
    const { data } = await sysClient.from('rooms').select('*').eq('id', targetRoomId).single();
    if (data) room = data;
  } catch {}
  if (!room) throw new ApiError(404, 'This unit was not found.');
  if (room.is_active === false) {
    throw new ApiError(409, 'This unit is offline for maintenance. Choose another unit or ask staff to reactivate it.');
  }

  // Accommodation Taxonomy & Duration Validation
  const parsedRoom = parseOfferingTags(room.amenities, room);
  const resolvedOfferingType = req.body?.offering_type || parsedRoom.offering_type;
  const ALLOWED_OFFERING_TYPES = ['room', 'villa', 'suite', 'cottage', 'cabana', 'offer', 'event'];

  if (!ALLOWED_OFFERING_TYPES.includes(resolvedOfferingType)) {
    throw new ApiError(422, `Desk Unit Allocation Failure: Unknown or unsupported category "${resolvedOfferingType}".`, { code: 'ERR_STAFF_ALLOC_422' });
  }

  if (req.body?.offering_type && req.body.offering_type !== parsedRoom.offering_type) {
    throw new ApiError(422, `Desk Unit Allocation Failure: Category discrepancy. Unit "${room.name}" is designated as ${parsedRoom.offering_type}, not ${req.body.offering_type}.`, { code: 'ERR_STAFF_ALLOC_422' });
  }

  const stayNights = Math.max(0, Math.round((new Date(check_out) - new Date(check_in)) / 86400000));

  // Stay-duration enforcement: Overnight accommodations require minimum 1 night
  if (['room', 'villa', 'suite'].includes(resolvedOfferingType) && stayNights < 1) {
    throw new ApiError(422, `Desk Unit Allocation Failure: Overnight accommodations (${resolvedOfferingType}s) require a minimum 1 night stay.`, { code: 'ERR_STAFF_ALLOC_422' });
  }

  // 1. Resolve exact requested check-in and check-out timestamps with specific times
  const reqCinTime = normalizeTo24Hour(check_in_time, '14:00');
  const reqCoutTime = normalizeTo24Hour(check_out_time, '12:00');
  const reqStartMs = parseBookingTimeMs(check_in, reqCinTime);
  const reqEndMs = parseBookingTimeMs(check_out, reqCoutTime);

  if (reqEndMs <= reqStartMs) {
    throw new ApiError(422, 'Check-out time must be strictly after check-in time');
  }

  // 2. Expand search window by 1 day on each side to detect 2-hour buffer overlap on boundary dates
  const searchStart = addDaysISO(check_in, -1);
  const searchEnd = addDaysISO(check_out, 1);

  let candidateRes = [];
  try {
    const { data } = await sysClient.from('reservations')
      .select('id, check_in, check_out, notes, status, room_id, guest_name')
      .eq('room_id', targetRoomId)
      .in('status', ['pending', 'confirmed', 'checked_in', 'on_hold', 'maintenance'])
      .lt('check_in', searchEnd)
      .gt('check_out', searchStart);
    if (data) candidateRes = [...data];
  } catch {}

  // Resilient local store active bookings merge
  const localActive = getLocalReservations().filter((b) =>
    b.room_id === targetRoomId &&
    ['pending', 'confirmed', 'checked_in', 'on_hold', 'maintenance'].includes(b.status) &&
    b.check_in < searchEnd &&
    b.check_out > searchStart
  );
  for (const lb of localActive) {
    if (!candidateRes.some((ar) => ar.id === lb.id)) {
      candidateRes.push(lb);
    }
  }

  // 3. Exact 2-Hour Turnaround Collision Evaluation
  const collidingReservations = [];
  for (const resv of candidateRes) {
    const times = extractBookingTimes(resv);
    const bStartMs = parseBookingTimeMs(resv.check_in, times.check_in_time);
    const bEndMs = parseBookingTimeMs(resv.check_out, times.check_out_time);
    if (isBookingCollisionWithGap(reqStartMs, reqEndMs, bStartMs, bEndMs, TWO_HOURS_MS)) {
      collidingReservations.push({
        ...resv,
        times,
        bStartMs,
        bEndMs,
      });
    }
  }

  const roomUnits = Math.max(1, Number(room.units) || 1);
  let finalNotes = (notes || '').trim();

  // Evaluate unit collisions
  const collidingUnits = new Set();
  let unassignedCollisions = 0;
  for (const c of collidingReservations) {
    const unitMatch = (c.notes || '').match(/\[?(?:Unit\s*|u)(\d+)\]?/i);
    if (unitMatch) {
      const u = parseInt(unitMatch[1], 10);
      if (u >= 1 && u <= roomUnits) collidingUnits.add(u);
    } else {
      unassignedCollisions++;
    }
  }

  // Explicit unit request conflict check
  const requestedUnitMatch = finalNotes.match(/\[?(?:Unit\s*|u)(\d+)\]?/i);
  if (requestedUnitMatch) {
    const requestedUnit = parseInt(requestedUnitMatch[1], 10);
    if (collidingUnits.has(requestedUnit)) {
      throw new ApiError(409, `Unit ${requestedUnit} is already reserved for that time slot. A mandatory 2-hour preparation gap is required between stays. The earlier booking holds priority.`);
    }
  }

  // If all physical units are occupied or colliding with the 2-hour buffer
  if (collidingUnits.size + unassignedCollisions >= roomUnits || collidingReservations.length >= roomUnits) {
    throw new ApiError(409, 'That accommodation is already reserved for that time slot. A mandatory 2-hour preparation gap is required between stays. The earlier booking holds priority.');
  }

  // Auto-assign available unit if multi-unit
  if (roomUnits > 1 && !requestedUnitMatch) {
    let freeUnit = 1;
    for (let u = 1; u <= roomUnits; u++) {
      if (!collidingUnits.has(u)) {
        freeUnit = u;
        break;
      }
    }
    finalNotes = `[Unit ${freeUnit}] ${finalNotes}`.trim();
  }

  if (terms_accepted) {
    if (!finalNotes.includes('[Terms: Accepted]')) {
      finalNotes = `${finalNotes} [Terms: Accepted]`.trim();
    }
  }

  if (!finalNotes.includes('[Check-In:')) {
    finalNotes = `${finalNotes} [Check-In: ${reqCinTime}, Check-Out: ${reqCoutTime}]`.trim();
  }

  if (!/\[BookingType:/i.test(finalNotes)) {
    finalNotes = `${finalNotes} [BookingType:${resolvedOfferingType}]`.trim();
  }

  const roomName = room.name;
  const roomRate = room.rate_php;
  const nights = Math.max(1, Math.round((new Date(check_out) - new Date(check_in)) / 86400000));
  // Guest bookings are priced exactly as the booking page shows them. Desk bookings keep the desk rules.
  const serverCalculatedTotal = isDeskStaff
    ? calculateOfferingTotal({
        rate_php: roomRate,
        nights,
        guests,
        offering_type: resolvedOfferingType,
        specs: parsedRoom.specs,
      }) + computeVerifiedPoolAddonFee(finalNotes, guests)
    : computeGuestStayTotal({ rate_php: roomRate, check_in, check_out }).grandTotal;
  const total_php = (actorRole === 'administrator' && customTotal && customTotal > 0)
    ? Number(customTotal)
    : serverCalculatedTotal;
  const downpayment_php = (actorRole === 'administrator' && customDownpayment !== undefined)
    ? Number(customDownpayment)
    : Math.round(total_php * (isDeskStaff ? 0.3 : 0.5));

  const finalGuestName = (guest_name || guestName || req.user?.full_name || req.user?.name || '').trim();
  if (!finalGuestName || finalGuestName.length < 2) {
    throw new ApiError(400, 'Primary guest name is required for booking manifest (minimum 2 characters).');
  }

  const finalGuestEmail = (email || guest_email || req.user?.email || '').trim();
  if (!finalGuestEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(finalGuestEmail)) {
    throw new ApiError(400, 'A valid guest email address is required for official booking voucher delivery.');
  }

  const rawPhone = (phone || req.user?.phone || '').trim();
  const finalPhone = rawPhone ? rawPhone.replace(/\D/g, '').replace(/^63(?=\d{10})/, '0').slice(0, 11) : '';
  if (!/^09\d{9}$/.test(finalPhone)) {
    throw new ApiError(400, 'Mobile phone must be strictly an 11-digit Philippine mobile number starting with 09 (e.g. 09171234567).');
  }

  const finalPaymentMethod = (payment_method || 'GCash').trim();
  if (!finalPaymentMethod) {
    throw new ApiError(400, 'Preferred downpayment method is required.');
  }

  if (req.user?.id) {
    const profileUpdates = {};
    if (finalPhone && finalPhone !== req.user.phone) {
      profileUpdates.phone = finalPhone;
    }
    if (finalGuestName && (!req.user.full_name || req.user.full_name === 'Resident Guest') && req.user.role === 'customer') {
      profileUpdates.full_name = finalGuestName;
    }
    if (Object.keys(profileUpdates).length > 0) {
      try {
        await sysClient.from('profiles').update(profileUpdates).eq('id', req.user.id);
      } catch {}
    }
  }

  let targetGuestId = req.user?.id || null;
  // If front desk/accounting/administrator creates a booking for a guest, check if guest email matches a customer profile
  if (isDeskStaff) {
    if (finalGuestEmail) {
      try {
        const { data: matchedProf } = await sysClient.from('profiles').select('id').ilike('email', finalGuestEmail).maybeSingle();
        targetGuestId = matchedProf?.id || null;
      } catch {
        targetGuestId = null;
      }
    } else {
      targetGuestId = null;
    }
  }

  const bookingCode = req.body?.booking_code || req.body?.reference || `RV-${(check_in || getManilaTodayISO()).slice(0, 4)}-${Math.floor(100000 + Math.random() * 900000)}`;

  // Written with the server client so every booking passes the checks above, whoever is signed in.
  const client = sysClient;
  const insertPayload = {
    booking_code: bookingCode,
    room_id: targetRoomId,
    check_in,
    check_out,
    guests,
    notes: finalNotes,
    total_php,
    downpayment_php,
    payment_method: finalPaymentMethod,
    payment_status: (isDeskStaff && payment_status) ? normalizePaymentStatus(payment_status) : 'unpaid',
    status: isDeskStaff ? (customStatus || 'confirmed') : 'pending',
    guest_name: finalGuestName,
    email: finalGuestEmail,
    phone: finalPhone,
  };
  if (targetGuestId) {
    insertPayload.guest_id = targetGuestId;
  }

  let stay = null;
  const { data: dbStay, error } = await client.from('reservations')
    .insert(insertPayload)
    .select('*, rooms(name, slug, category, amenities, rate_php), profiles(full_name, phone, email)').single();
  
  if (error) {
    const raced = ['23P01', '23505'].includes(error.code);
    if (raced) {
      throw new ApiError(409, 'That room was just booked for those dates — please pick another.');
    }
    if (error.code === '42501' || (error.message && error.message.includes('row-level security'))) {
      console.warn('[Reservations Service] Supabase RLS active; committing to resilient local reservation store.');
      const reservationId = crypto.randomUUID();
      stay = {
        id: reservationId,
        booking_code: bookingCode,
        guest_id: targetGuestId,
        room_id: targetRoomId,
        check_in,
        check_out,
        guests,
        notes: finalNotes,
        total_php,
        downpayment_php,
        payment_method: finalPaymentMethod,
        payment_status: normalizePaymentStatus(payment_status),
        status: customStatus || 'confirmed',
        guest_name: finalGuestName,
        email: finalGuestEmail,
        guest_email: finalGuestEmail,
        phone: finalPhone,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        rooms: { name: roomName, slug: room.slug, category: room.category, amenities: room.amenities, rate_php: roomRate },
        profiles: { full_name: finalGuestName, phone: finalPhone, email: finalGuestEmail },
      };
      addLocalReservation(stay);
    } else {
      throw new ApiError(500, error.message);
    }
  } else {
    stay = dbStay;
    addLocalReservation(stay);
  }

  await redis.clear();

  await logAuditEvent({
    actor: req.user || { id: targetGuestId || 'guest', full_name: finalGuestName, email: finalGuestEmail, role: 'customer' },
    action: 'BOOKING_CREATE',
    resourceType: 'reservation',
    resourceId: stay.id,
    details: { room: stay.rooms?.name || roomName, check_in, check_out, guests, total_php, guest_name: finalGuestName },
    req,
  });

  // Broadcast real-time Data Payload 1 over TCP WebSocket channel
  try {
    broadcastPayload1('reservations:created', stay);
  } catch {}

  notifyStaff({
    type: 'booking',
    title: stay.status === 'checked_in' ? 'Walk-in checked in' : 'New booking',
    body: `${finalGuestName} booked ${stay.rooms?.name || roomName}, ${check_in} to ${check_out} (${guests} guest${Number(guests) === 1 ? '' : 's'}, ₱${Number(total_php).toLocaleString()}).`,
    reservationId: stay.id,
  });

  if (stay.status !== 'pending') pingSMS({
    profileId: req.user?.id || targetGuestId || null, reservationId: stay.id, toPhone: finalPhone,
    body: stay.status === 'checked_in'
      ? `Rock View Beach Resort: welcome! 🌊 Checked in to ${stay.rooms?.name || roomName}, ${check_in} → ${check_out} (${nights} night${nights > 1 ? 's' : ''}). Enjoy Bolinao!`
      : `Mabuhay! Rock View Beach Resort ✦ Confirmed: ${stay.rooms?.name || roomName}, ${check_in} → ${check_out} (${nights} night${nights > 1 ? 's' : ''}), ₱${total_php.toLocaleString()}. Check-in 2:00 PM.`,
  }).catch(() => {});

  stay.guest_email = stay.email || finalGuestEmail;
  return res.status(201).json(enrichReservationOffering(stay));
}));

r.get('/reservations/mine', optionalAuth, asyncH(async (req, res) => {
  const sysClient = await getSystemAdminClient();
  let query = sysClient.from('reservations')
    .select('*, rooms(name, slug, capacity, category, amenities, rate_php), reviews(id, rating)')
    .order('check_in', { ascending: false });

  // Identity is taken from the authenticated session only. Query-string identity
  // (email/phone/guest_id) is NOT honoured for anonymous callers — otherwise anyone
  // could enumerate another guest's bookings by guessing an email or phone number.
  const isAdmin = ['administrator', 'admin'].includes(req.user?.role);
  const isAuthed = Boolean(req.user && req.user.id);
  if (!isAuthed && !isAdmin) {
    return res.json([]);
  }
  const guestEmail = (req.user?.email || '').trim().toLowerCase();
  const guestPhone = (req.user?.phone || '').trim();
  const guestId = req.user?.id;

  if (!isAdmin) {
    if (guestId && guestEmail) {
      query = query.or(`guest_id.eq.${guestId},email.ilike.${guestEmail}`);
    } else if (guestEmail) {
      query = query.ilike('email', guestEmail);
    } else if (guestPhone) {
      query = query.eq('phone', guestPhone);
    } else if (guestId) {
      query = query.eq('guest_id', guestId);
    } else {
      return res.json([]);
    }
  }

  let data = null;
  try {
    const res = await query;
    data = res.data;
  } catch {}
  const dbList = Array.isArray(data) ? data : [];
  const localList = getLocalReservations().filter((b) => {
    if (isAdmin) return true;
    if (guestId && b.guest_id === guestId) return true;
    const matchEmail = (b.email || b.guest_email || '').toLowerCase();
    if (guestEmail && matchEmail === guestEmail) return true;
    if (guestPhone && b.phone === guestPhone) return true;
    return false;
  });

  const mergedMap = new Map();
  for (const b of [...localList, ...dbList]) {
    mergedMap.set(b.id, {
      ...b,
      guest_email: b.email || b.guest_email || '',
    });
  }

  return res.json(
    Array.from(mergedMap.values())
      .map(enrichReservationOffering)
      .sort((a, b) => String(b.check_in || '').localeCompare(String(a.check_in || '')))
  );
}));

r.patch('/reservations/:id/cancel', authenticate, asyncH(async (req, res) => {
  const sysClient = await getSystemAdminClient();
  let b = null;
  try {
    const res = await sysClient.from('reservations').select('*').eq('id', req.params.id).maybeSingle();
    b = res.data;
  } catch {}
  if (!b) {
    b = getLocalReservations().find((r) => r.id === req.params.id);
  }
  if (!b) throw new ApiError(404, 'Reservation not found');
  // Identity normalization stays here; the policy decision lives in lib/authz.js.
  const actorRole = normalizeEmployeeRole(req.user.role);
  const actorDept = resolveEmployeeDepartment(req.user);
  const isOwner = ownsReservation(req.user, b);
  const isStaff = isCancelStaff(actorRole, actorDept);
  const decision = evaluateCancellation(
    { isOwner, isStaff, status: b.status, createdAt: b.created_at || b.createdAt },
    Date.now()
  );
  if (!decision.ok) throw new ApiError(decision.status, decision.message);

  // Company refund policy: full refund within the free window, 50% afterwards.
  const totalPaid = Number(b.total_php ?? b.total ?? 0) || 0;
  const refundPercent = decision.refundPercent ?? 100;
  const refundAmount = Math.round((totalPaid * refundPercent) / 100);

  updateLocalReservation(b.id, { status: 'cancelled' });
  let cancelledStay = { ...b, status: 'cancelled' };

  try {
    const { data } = await sysClient.from('reservations')
      .update({ status: 'cancelled' }).eq('id', b.id)
      .select('*, rooms(name)').single();
    if (data) cancelledStay = data;
  } catch {}

  await redis.clear();

  await logAuditEvent({
    actor: req.user,
    action: 'BOOKING_CANCEL',
    resourceType: 'reservation',
    resourceId: b.id,
    details: { reason: 'Guest cancelled reservation', refundPercent, refundAmount, late: decision.late || false },
    req,
  });

  // Broadcast real-time Data Payload 1 over TCP WebSocket channel
  try {
    broadcastPayload1('reservations:updated', cancelledStay);
  } catch {}

  pingSMS({ profileId: req.user.id, reservationId: b.id, toPhone: req.user.phone,
    body: 'Rock View Beach Resort: your reservation was cancelled. The beach will miss you — rebook anytime.' }).catch(() => {});
  return res.json({ ...cancelledStay, refund_percent: refundPercent, refund_amount: refundAmount, late_cancellation: decision.late || false });
}));

// ---- staff & admin ----
r.get('/reservations', authenticate, requireReservationDesk, asyncH(async (req, res) => {
  const includeClosed = String(req.query.include_closed || '').toLowerCase() === 'true';
  const CLOSED_STATUSES = new Set(['checked_out', 'cancelled', 'rejected', 'no_show']);
  const sysClient = await getSystemAdminClient();
  const client = req.sb || sysClient;
  const dbList = [];
  try {
    const pageSize = 1000;
    for (let from = 0; from < 5000; from += pageSize) {
      let query = client.from('reservations')
        .select('*, profiles(full_name, phone, email), rooms(name, slug, category, amenities, rate_php)');
      if (!includeClosed) {
        query = query.not('status', 'in', '(checked_out,cancelled,rejected,no_show)');
      }
      const res = await query
        .order('check_in', { ascending: false })
        .range(from, from + pageSize - 1);
      if (res.error || !Array.isArray(res.data) || res.data.length === 0) break;
      dbList.push(...res.data);
      if (res.data.length < pageSize) break;
    }
  } catch {}
  const localList = getLocalReservations().filter((b) =>
    includeClosed || !CLOSED_STATUSES.has(String(b?.status || '').toLowerCase())
  );

  const mergedMap = new Map();
  for (const b of [...localList, ...dbList]) {
    mergedMap.set(b.id, {
      ...b,
      guest_email: b.email || b.guest_email || b.profiles?.email || '',
    });
  }

  return res.json(
    Array.from(mergedMap.values())
      .map(enrichReservationOffering)
      .sort((a, b) => String(b.check_in || '').localeCompare(String(a.check_in || '')))
  );
}));

r.patch('/reservations/:id/status', authenticate, requireReservationDesk,
  validate(z.object({ status: z.enum(['pending','confirmed','checked_in','checked_out','cancelled','on_hold','maintenance','disputed','escalated','no_show']) })),
  asyncH(async (req, res) => {
    const { status } = req.body;
    const sysClient = await getSystemAdminClient();
    const client = req.sb || sysClient;
    let data = null;
    const { data: dbData, error } = await client.from('reservations')
      .update({ status }).eq('id', req.params.id)
      .select('*, profiles(id, phone, full_name, email), rooms(name)').single();
    if (dbData) {
      data = dbData;
      updateLocalReservation(data.id, { status });
    } else {
      const localUpdated = updateLocalReservation(req.params.id, { status });
      if (localUpdated) {
        data = localUpdated;
      } else if (error) {
        throw new ApiError(error.code === '42501' ? 403 : 500, error.message);
      } else {
        throw new ApiError(404, 'Reservation not found');
      }
    }

    await redis.clear();

    await logAuditEvent({
      actor: req.user,
      action: 'BOOKING_STATUS_UPDATE',
      resourceType: 'reservation',
      resourceId: data.id,
      details: { status, guest_name: data.guest_name || data.profiles?.full_name, room: data.rooms?.name },
      req,
    });

    const msg =
      status === 'checked_in'  ? `Rock View Beach Resort: welcome! 🌊 Checked in to ${data.rooms?.name || 'your room'}. Enjoy Bolinao!` :
      status === 'checked_out' ? `Rock View Beach Resort: safe travels ✦ Salamat for staying with us. Rate your stay in My Bookings!` :
      status === 'cancelled'   ? 'Rock View Beach Resort: your reservation was cancelled by our team. Rebook anytime.' : null;
    const toPhone = data.phone || data.profiles?.phone;
    if (msg && toPhone) pingSMS({ profileId: data.guest_id || data.profiles?.id, reservationId: data.id,
      toPhone, body: msg }).catch(() => {});
    return res.json(data);
  }));

// PATCH /reservations/:id — General administrative folio update
r.patch('/reservations/:id', authenticate, requireReservationDesk, asyncH(async (req, res) => {
  const allowedFields = [
    'room_id', 'check_in', 'check_out', 'check_in_time', 'check_out_time',
    'guests', 'total_php', 'downpayment_php', 'balance_php', 'payment_method',
    'payment_status', 'status', 'notes', 'guest_name', 'phone', 'email',
    'offering_type', 'is_maintenance', 'cancellation_reason'
  ];
  const updatePayload = { updated_at: new Date().toISOString() };
  for (const f of allowedFields) {
    if (req.body[f] !== undefined) {
      updatePayload[f] = f === 'payment_status' ? normalizePaymentStatus(req.body[f]) : req.body[f];
    }
  }

  const sysClient = await getSystemAdminClient();
  const client = req.sb || sysClient;
  let data = null;
  const { data: dbData, error } = await client.from('reservations')
    .update(updatePayload)
    .eq('id', req.params.id)
    .select('*, profiles(id, phone, full_name, email), rooms(name, slug, category, amenities, rate_php)')
    .single();

  if (dbData) {
    data = dbData;
    updateLocalReservation(data.id, updatePayload);
  } else {
    const localUpdated = updateLocalReservation(req.params.id, updatePayload);
    if (localUpdated) {
      data = localUpdated;
    } else if (error) {
      throw new ApiError(error.code === '42501' ? 403 : 500, error.message);
    } else {
      throw new ApiError(404, 'Reservation not found');
    }
  }

  await redis.clear();

  await logAuditEvent({
    actor: req.user,
    action: 'BOOKING_UPDATE',
    resourceType: 'reservation',
    resourceId: data.id,
    details: { updatePayload },
    req,
  });

  return res.json(enrichReservationOffering(data));
}));

// POST /reservations/:id/refund-request
const disputeSchema = z.object({
  reservation_id: z.string().uuid().nullable().optional(),
  category: z.string().trim().min(1).max(120),
  description: z.string().trim().min(3).max(1000),
});

// A guest's dispute about one of their own bookings. Flags the booking for the recovery team and records the audit entry.
r.post('/disputes', authenticate, validate(disputeSchema), asyncH(async (req, res) => {
  const { category, description } = req.body;
  const reservationId = req.body.reservation_id || null;
  const sysClient = await getSystemAdminClient();

  if (reservationId) {
    const { data: booking, error } = await sysClient
      .from('reservations')
      .select('id, guest_id, email, notes')
      .eq('id', reservationId)
      .maybeSingle();
    if (error) throw new ApiError(500, error.message);
    if (!booking || !ownsReservation(req.user, booking)) {
      throw new ApiError(404, 'We could not find that booking on your account.');
    }
    const notes = [booking.notes, `[CLIENT_DISPUTE]: ${description}`].filter(Boolean).join('\n');
    const { error: updateError } = await sysClient
      .from('reservations')
      .update({ status: 'disputed', notes })
      .eq('id', reservationId);
    if (updateError) throw new ApiError(500, updateError.message);
  }

  await logAuditEvent({
    actor: req.user,
    action: 'CLIENT_DISPUTE_FILED',
    resourceType: 'dispute',
    resourceId: reservationId,
    details: {
      reservation_id: reservationId || 'unspecified',
      category,
      description,
      source_namespace: '/client',
      target_namespace: '/recovery',
    },
    req,
  });
  return res.status(201).json({ success: true, reservation_id: reservationId });
}));

r.post('/reservations/:id/refund-request', authenticate,
  validate(z.object({
    reason: z.string().max(500).optional(),
    amount: z.coerce.number().optional(),
  })),
  asyncH(async (req, res) => {
    const sysClient = await getSystemAdminClient();
    const client = req.sb || sysClient;
    const { data: b, error } = await client.from('reservations')
      .select('*, profiles(id, phone, full_name, email), rooms(name)')
      .eq('id', req.params.id)
      .single();
    if (error || !b) throw new ApiError(404, 'Reservation not found');

    const isOwner = b.guest_id === req.user.id ||
      Boolean(req.user.email && (b.email || b.guest_email) && (b.email || b.guest_email).toLowerCase() === req.user.email.toLowerCase()) ||
      Boolean(b.profiles?.email && req.user.email && b.profiles.email.toLowerCase() === req.user.email.toLowerCase());
    const actorRole = normalizeEmployeeRole(req.user.role);
  const actorDept = resolveEmployeeDepartment(req.user);
  const isStaff = ['administrator', 'receptionist', 'accounting'].includes(actorRole) || (actorRole === 'staff' && actorDept === 'front_desk');
    if (!isOwner && !isStaff) {
      throw new ApiError(403, 'Unauthorized to request a refund for this booking');
    }

    const refundReason = req.body.reason || 'Guest requested refund for booking';
    const refundAmount = req.body.amount || b.downpayment_php || b.total_php || 0;
    const todayStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const updatedNotes = `${b.notes || ''}\n[Refund Requested ${todayStr}]: ${refundReason} (₱${refundAmount})`.trim();

    const { data: updated, error: updateErr } = await sysClient.from('reservations')
      .update({
        payment_status: 'refund_pending',
        notes: updatedNotes,
      })
      .eq('id', b.id)
      .select('*, profiles(id, phone, full_name, email), rooms(name)')
      .single();

    if (updateErr) throw new ApiError(500, updateErr.message);

    await redis.clear();

    const targetEmail = b.email || b.guest_email || b.profiles?.email || req.user.email;
    const guestName = b.guest_name || b.profiles?.full_name || req.user.full_name || 'Valued Guest';
    const roomName = b.rooms?.name || 'Patar Beach Suite';

    if (targetEmail) {
      sendRefundRequestedEmail({
        to: targetEmail,
        name: guestName,
        reservationId: b.id,
        roomName,
        checkIn: b.check_in,
        checkOut: b.check_out,
        amount: refundAmount,
        reason: refundReason,
        dateRequested: todayStr,
      }).catch((e) => console.warn('[Refund Request Mail Warning]', e.message));
    }

    try {
      await insertNotification({
        userId: b.guest_id || req.user.id,
        title: 'Refund Request In Process',
        body: `Your refund request for ${roomName} (₱${refundAmount.toLocaleString()}) has been received and is being processed.`,
        recipient: guestName,
        client: sysClient,
      });
      await insertNotification({
        title: 'Guest Refund Requested',
        body: `Guest ${guestName} requested refund of ₱${refundAmount.toLocaleString()} for ${roomName} (#${b.id.slice(0, 8)}).`,
        type: 'booking',
        recipient: 'Accounting Desk',
        client: sysClient,
      });
    } catch (notifErr) {
      console.warn('[Notification Insert Warning]', notifErr?.message);
    }

    await logAuditEvent({
      actor: req.user,
      action: 'REFUND_REQUESTED',
      resourceType: 'reservation',
      resourceId: b.id,
      details: { amount: refundAmount, reason: refundReason, guest_name: guestName, room: roomName },
      req,
    });

    return res.json({ success: true, message: 'Refund request submitted and processing notification dispatched.', reservation: updated });
  })
);

// POST /reservations/:id/refund-confirm
r.post('/reservations/:id/refund-confirm', authenticate, requireFinanceOrAdmin,
  validate(z.object({
    amount: z.coerce.number().optional(),
    refund_method: z.string().optional(),
    reference_number: z.string().optional(),
    cancel_booking: z.boolean().default(true),
  })),
  asyncH(async (req, res) => {
    const sysClient = await getSystemAdminClient();
    const { data: b, error } = await sysClient.from('reservations')
      .select('*, profiles(id, phone, full_name, email), rooms(name)')
      .eq('id', req.params.id)
      .single();
    if (error || !b) throw new ApiError(404, 'Reservation not found');

    const refundAmount = req.body.amount || b.downpayment_php || b.total_php || 0;
    const refundMethod = req.body.refund_method || b.payment_method || 'GCash / Electronic Transfer';
    const refNum = req.body.reference_number || `REF-${Date.now().toString().slice(-6)}`;
    const todayStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const updatedNotes = `${b.notes || ''}\n[Refund Confirmed ${todayStr}]: ₱${refundAmount} via ${refundMethod} (Ref: ${refNum})`.trim();

    const updatePayload = {
      payment_status: 'refunded',
      notes: updatedNotes,
    };
    if (req.body.cancel_booking) {
      updatePayload.status = 'cancelled';
    }

    const { data: updated, error: updateErr } = await sysClient.from('reservations')
      .update(updatePayload)
      .eq('id', b.id)
      .select('*, profiles(id, phone, full_name, email), rooms(name)')
      .single();

    if (updateErr) throw new ApiError(500, updateErr.message);

    await redis.clear();

    const targetEmail = b.email || b.guest_email || b.profiles?.email;
    const guestName = b.guest_name || b.profiles?.full_name || 'Valued Guest';
    const roomName = b.rooms?.name || 'Patar Beach Suite';

    if (targetEmail) {
      sendRefundConfirmedEmail({
        to: targetEmail,
        name: guestName,
        reservationId: b.id,
        roomName,
        amount: refundAmount,
        refundMethod,
        referenceNumber: refNum,
        dateProcessed: todayStr,
      }).catch((e) => console.warn('[Refund Confirmed Mail Warning]', e.message));
    }

    const toPhone = b.phone || b.profiles?.phone;
    if (toPhone) {
      pingSMS({
        profileId: b.guest_id || b.profiles?.id,
        reservationId: b.id,
        toPhone,
        body: `Rock View Beach Resort: Your refund of ₱${refundAmount.toLocaleString()} for ${roomName} has been processed via ${refundMethod}. Ref: ${refNum}. Salamat!`,
      }).catch(() => {});
    }

    try {
      await insertNotification({
        userId: b.guest_id || null,
        title: 'Refund Approved & Processed',
        body: `Refund of ₱${refundAmount.toLocaleString()} has been sent to your account via ${refundMethod}. Ref: ${refNum}.`,
        recipient: guestName,
        client: sysClient,
      });
    } catch (notifErr) {
      console.warn('[Notification Insert Warning]', notifErr?.message);
    }

    await logAuditEvent({
      actor: req.user,
      action: 'REFUND_CONFIRMED',
      resourceType: 'reservation',
      resourceId: b.id,
      details: { amount: refundAmount, method: refundMethod, ref: refNum, guest_name: guestName },
      req,
    });

    return res.json({ success: true, message: 'Refund confirmed and confirmation email dispatched to guest.', reservation: updated });
  })
);

r.delete('/reservations/:id', authenticate, requireAdmin, asyncH(async (req, res) => {
  const sysClient = (await getSystemAdminClient().catch(() => null)) || admin;
  const resId = req.params.id;

  deleteLocalReservation(resId);

  try {
    await sysClient.from('room_locks').delete().eq('reservation_id', resId);
  } catch {}

  const { error } = await sysClient.from('reservations').delete().eq('id', resId);
  if (error) {
    // If foreign keys restrict deletion, soft delete to cancelled status
    const { error: updErr } = await sysClient.from('reservations').update({ status: 'cancelled' }).eq('id', resId);
    if (updErr) throw new ApiError(500, 'This booking could not be deleted or cancelled. Try again.');
  }

  await redis.clear();
  await logAuditEvent({
    actor: req.user,
    action: 'BOOKING_DELETE',
    resourceType: 'reservation',
    resourceId: resId,
    details: { deleted: true },
    req,
  });

  // Broadcast real-time Data Payload 1 over TCP WebSocket channel
  try {
    broadcastPayload1('reservations:deleted', { id: resId });
  } catch {}

  return res.json({ success: true, deleted_id: resId });
}));

export default r;
