import type { PaymentState } from './stayPayment.ts';
import type { ReservationActionKey } from './reservationActionsMenu.ts';

export type ViewTone = 'info' | 'positive' | 'caution' | 'negative' | 'neutral';

export interface ReservationRecord {
  id?: string | number | null;
  booking_code?: string | null;
  guest_name?: string | null;
  phone?: string | null;
  notes?: string | null;
  status?: string | null;
  check_in?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  profiles?: { full_name?: string | null; phone?: string | null } | null;
}

/** Actions that open their own dialog, so the reservation view closes before they run. */
export const ACTIONS_THAT_OPEN_ANOTHER_DIALOG: ReadonlySet<ReservationActionKey> = new Set<ReservationActionKey>([
  'edit',
  'receipt',
  'timeline',
  'refund_request',
  'refund_confirm',
  'remove',
]);

const STATUS_LABELS = new Map<string, string>([
  ['pending', 'Pending'],
  ['confirmed', 'Confirmed'],
  ['checked_in', 'Checked in'],
  ['checked_out', 'Checked out'],
  ['on_hold', 'On hold'],
  ['maintenance', 'Maintenance'],
  ['no_show', 'No-show'],
  ['cancelled', 'Cancelled'],
  ['disputed', 'Disputed'],
  ['escalated', 'Disputed'],
]);

const STATUS_TONES = new Map<string, ViewTone>([
  ['pending', 'caution'],
  ['confirmed', 'positive'],
  ['checked_in', 'info'],
  ['checked_out', 'neutral'],
  ['on_hold', 'caution'],
  ['maintenance', 'negative'],
  ['no_show', 'neutral'],
  ['cancelled', 'negative'],
  ['disputed', 'negative'],
  ['escalated', 'negative'],
]);

const PAYMENT_LABELS: Record<PaymentState, string> = {
  paid: 'Paid',
  partially_paid: 'Partial',
  unpaid: 'Unpaid',
  refund_pending: 'Refund due',
  refunded: 'Refunded',
};

const PAYMENT_TONES: Record<PaymentState, ViewTone> = {
  paid: 'positive',
  partially_paid: 'caution',
  unpaid: 'negative',
  refund_pending: 'negative',
  refunded: 'neutral',
};

const INTERNAL_NOTE_TAGS = /\[(?:BookingType|Unit)[^\]]*\]/gi;

function statusKey(status: unknown): string {
  return String(status || 'pending').trim().toLowerCase();
}

export function reservationStatusLabel(status: unknown): string {
  const key = statusKey(status);
  return STATUS_LABELS.get(key) ?? key.replace(/_/g, ' ').replace(/^\w/, (letter) => letter.toUpperCase());
}

export function reservationStatusTone(status: unknown): ViewTone {
  return STATUS_TONES.get(statusKey(status)) ?? 'neutral';
}

export function reservationPaymentLabel(state: PaymentState): string {
  return PAYMENT_LABELS[state];
}

export function reservationPaymentTone(state: PaymentState): ViewTone {
  return PAYMENT_TONES[state];
}

export function reservationGuestName(booking: ReservationRecord): string {
  return booking.guest_name || booking.profiles?.full_name || 'Guest User';
}

export function reservationFolioCode(booking: ReservationRecord): string {
  return booking.booking_code || `RV-${String(booking.id || '').slice(0, 8).toUpperCase()}`;
}

export function reservationPhone(booking: ReservationRecord): string {
  return booking.phone || booking.profiles?.phone || '';
}

export function reservationNotes(booking: ReservationRecord): string {
  return (booking.notes || '').replace(INTERNAL_NOTE_TAGS, '').replace(/[ \t]{2,}/g, ' ').trim();
}

const CLOSED_FOLIO_STATUSES: ReadonlySet<string> = new Set([
  'checked_out',
  'cancelled',
  'rejected',
  'no_show',
]);

/** True for open/active folios (pending requests, checked-in stays, confirmed bookings) shown in the Reservations list. */
export function isActiveReservationFolio(booking: Pick<ReservationRecord, 'status'> | null | undefined): boolean {
  return !CLOSED_FOLIO_STATUSES.has(statusKey(booking?.status));
}

function manilaTodayDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** True for upcoming or currently checked-in folios counted in the Reservations sidebar badge. */
export function isUpcomingReservationFolio(
  booking: Pick<ReservationRecord, 'status' | 'check_in'> & { check_out?: string | null } | null | undefined,
  todayIso: string = manilaTodayDate()
): boolean {
  if (!booking || !isActiveReservationFolio(booking)) return false;
  const status = statusKey(booking.status);
  const checkIn = String(booking.check_in || '').slice(0, 10);
  const checkOut = String(booking.check_out || checkIn).slice(0, 10);
  if (!checkIn) return false;
  if (status === 'checked_in') {
    return checkOut >= todayIso;
  }
  return checkIn >= todayIso;
}

/** Order active folios so the latest requests, active check-ins, and newest arrivals appear first. */
export function sortLatestActiveReservations<T extends Pick<ReservationRecord, 'created_at' | 'updated_at' | 'check_in'>>(
  bookings: readonly T[]
): T[] {
  return [...bookings].sort((a, b) => {
    const keyA = String(a?.created_at || a?.updated_at || a?.check_in || '');
    const keyB = String(b?.created_at || b?.updated_at || b?.check_in || '');
    return keyB.localeCompare(keyA);
  });
}
