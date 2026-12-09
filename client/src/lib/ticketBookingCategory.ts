import { getManilaTodayISO } from './offeringSpecs.ts';

export type BookingStageKey =
  | 'checked_in'
  | 'upcoming_checkin'
  | 'recent_checkout'
  | 'long_ago'
  | 'issue_cancelled';

export interface BookingStageCategory {
  key: BookingStageKey;
  colorName: 'green' | 'yellow' | 'orange' | 'gray' | 'red';
  label: string;
  legendText: string;
  accentColor: string;
  badgeBg: string;
  badgeText: string;
  darkBadgeBg: string;
  darkBadgeText: string;
}

export const BOOKING_STAGE_CATEGORIES: readonly BookingStageCategory[] = [
  {
    key: 'checked_in',
    colorName: 'green',
    label: 'Checked In',
    legendText: 'Green · Checked In (In-house)',
    accentColor: '#16A34A',
    badgeBg: '#DCFCE7',
    badgeText: '#166534',
    darkBadgeBg: 'rgba(22, 163, 74, 0.22)',
    darkBadgeText: '#86EFAC',
  },
  {
    key: 'upcoming_checkin',
    colorName: 'yellow',
    label: 'Check-in Pending',
    legendText: 'Yellow · Check-in Pa Lang / Upcoming',
    accentColor: '#CA8A04',
    badgeBg: '#FEF9C3',
    badgeText: '#854D0E',
    darkBadgeBg: 'rgba(202, 138, 4, 0.24)',
    darkBadgeText: '#FDE047',
  },
  {
    key: 'recent_checkout',
    colorName: 'orange',
    label: 'Recent Checkout',
    legendText: 'Orange · Kakacheck-out (≤14d)',
    accentColor: '#EA580C',
    badgeBg: '#FFEDD5',
    badgeText: '#9A3412',
    darkBadgeBg: 'rgba(234, 88, 12, 0.24)',
    darkBadgeText: '#FDBA74',
  },
  {
    key: 'long_ago',
    colorName: 'gray',
    label: 'Matagal na',
    legendText: 'Gray · Matagal na / Past Stay',
    accentColor: '#64748B',
    badgeBg: '#F1F5F9',
    badgeText: '#334155',
    darkBadgeBg: 'rgba(100, 116, 139, 0.25)',
    darkBadgeText: '#CBD5E1',
  },
  {
    key: 'issue_cancelled',
    colorName: 'red',
    label: 'Cancelled / Issue',
    legendText: 'Red · Cancelled / No-Show / Issue',
    accentColor: '#DC2626',
    badgeBg: '#FEE2E2',
    badgeText: '#991B1B',
    darkBadgeBg: 'rgba(220, 38, 38, 0.24)',
    darkBadgeText: '#FCA5A5',
  },
];

const BY_KEY = new Map<BookingStageKey, BookingStageCategory>(
  BOOKING_STAGE_CATEGORIES.map((c) => [c.key, c])
);

const RECENT_CHECKOUT_WINDOW_DAYS = 14;

function ymdToEpochDays(ymd?: string | null): number | null {
  const s = String(ymd || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/**
 * Classifies a reservation into one of 5 color-coded stay categories for staff
 * on-the-spot ticket creation: Green (checked in), Yellow (check-in pending),
 * Orange (recently checked out), Gray (old / matagal na), Red (cancelled / issue).
 */
export function classifyTicketBookingStage(
  booking: { status?: string | null; check_in?: string | null; check_out?: string | null },
  todayIso: string = getManilaTodayISO()
): BookingStageCategory {
  const status = String(booking?.status || 'pending').trim().toLowerCase();

  if (['checked_in', 'late_checkout'].includes(status)) {
    return BY_KEY.get('checked_in')!;
  }

  if (['cancelled', 'rejected', 'no_show', 'disputed', 'escalated', 'refund_pending', 'maintenance'].includes(status)) {
    return BY_KEY.get('issue_cancelled')!;
  }

  const todayDays = ymdToEpochDays(todayIso);
  const checkoutDays = ymdToEpochDays(booking?.check_out || booking?.check_in);

  if (status === 'checked_out') {
    if (todayDays !== null && checkoutDays !== null && todayDays - checkoutDays > RECENT_CHECKOUT_WINDOW_DAYS) {
      return BY_KEY.get('long_ago')!;
    }
    return BY_KEY.get('recent_checkout')!;
  }

  // Pending / confirmed / on_hold: if scheduled dates ended >14 days ago without check-in, treat as archived/old
  if (todayDays !== null && checkoutDays !== null && todayDays - checkoutDays > RECENT_CHECKOUT_WINDOW_DAYS) {
    return BY_KEY.get('long_ago')!;
  }

  return BY_KEY.get('upcoming_checkin')!;
}
