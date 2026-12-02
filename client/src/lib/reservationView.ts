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
