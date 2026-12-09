import { addDaysISO, getManilaTodayISO } from './offeringSpecs';
import { computeStayPrice, nightsBetween, type Room } from './guestRooms';

/**
 * Guest-dashboard access switch. When false (default), /client requires a resident
 * sign-in and shows only that account's real, database-backed data — nothing on-device
 * or sampled. Set to true only to re-enable the sign-in-skipped preview mode for review.
 */
export const CLIENT_DIRECT_ACCESS = false;

/** Set to true to show GCash and Maya to guests again. While false they are hidden, and their code stays in place. */
export const WALLET_PAYMENTS_ENABLED = false;

export const RESORT_CONTACT = {
  phoneDisplay: '+63 900 555 0123',
  phoneHref: '+639005550123',
  email: 'hello@rockviewresort.ph',
  addressLine: 'Patar Coastal Road, Brgy. Patar, Bolinao, Pangasinan',
  mapsUrl: 'https://www.google.com/maps/search/?api=1&query=Rock+View+Beach+Resort,+Patar+Road,+Bolinao,+Pangasinan',
  checkInTime: '2:00 PM',
  checkOutTime: '12:00 NN',
} as const;

export type BookingStatus = 'pending' | 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled' | 'disputed';
/** device: booked on this browser · account: loaded from the signed-in resident's reservations · sample: preview data */
export type BookingSource = 'device' | 'account' | 'sample';
export type StayPhase = 'upcoming' | 'current' | 'past' | 'cancelled';

export interface GuestBooking {
  id: string;
  /** Reservation id in the resort database, when the booking reached it. */
  dbId?: string;
  reference: string;
  source: BookingSource;
  roomId: string;
  roomName: string;
  roomCategory: string;
  roomImage: string;
  roomCapacity: number;
  rate: number;
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  guests: number;
  nightsTotal: number;
  total: number;
  status: BookingStatus;
  paymentMethod: string;
  paymentStatus: string;
  /** Keypad PIN shown only on the device that made the booking; never written to shared reservation notes. */
  arrivalPin?: string;
  matchMode?: 'auto' | 'manual';
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  notes?: string;
  createdAt: string;
}

export interface GuestPaymentMethod {
  id: string;
  type: 'gcash' | 'maya' | 'card';
  label: string;
  brand?: string;
  holder: string;
  /** Only the last four digits are ever stored. */
  last4: string;
  expiry?: string;
  isDefault: boolean;
  addedAt: string;
}

export interface GuestProfile {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  street: string;
  city: string;
  province: string;
  zip: string;
  country: string;
  emergencyName: string;
  emergencyRelation: string;
  emergencyPhone: string;
  specialRequests: string;
  notifySms: boolean;
  notifyEmail: boolean;
  notifyOffers: boolean;
  memberSince: string;
}

export interface GuestRequest {
  id: string;
  bookingId?: string;
  bookingRef?: string;
  roomName?: string;
  topic: string;
  message: string;
  createdAt: string;
  /** sent: logged with the resort · device: saved on this device only */
  delivery: 'sent' | 'device';
  /** Ticket number the guest quotes to the front desk, e.g. TK-1128-4821. Older requests have none. */
  ticketNumber?: string;
  subject?: string;
  priority?: 'normal' | 'urgent';
  /** A ticket stays open until the guest marks it resolved. */
  status?: 'open' | 'resolved';
}

export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

/** A support ticket as the resort database holds it. */
export interface GuestTicket {
  id: string;
  tracking_id: string;
  category: string;
  priority: 'normal' | 'urgent';
  subject: string;
  details: string;
  status: TicketStatus;
  booking_code?: string | null;
  room_name?: string | null;
  assigned_name?: string | null;
  assigned_employee_id?: string | null;
  /** Every staff member who acted on the ticket, with their employee ID, in the order they first acted. */
  handlers?: { name: string; employee_id: string | null }[];
  resolution_note?: string | null;
  rating?: number | null;
  feedback?: string | null;
  created_at: string;
  resolved_at?: string | null;
}

/** Profile details, saved payment methods, and help requests kept on this device. */
export interface GuestAccount {
  isSample: boolean;
  profile: GuestProfile;
  payments: GuestPaymentMethod[];
  requests: GuestRequest[];
}

// ---------------------------------------------------------------------------
// Device storage
// ---------------------------------------------------------------------------

export const PREVIEW_SCOPE = 'preview';
const BOOKINGS_KEY = 'rv_guest_bookings_v1';
const ACCOUNT_KEY_PREFIX = 'rv_guest_account_v1:';
export const GUEST_BOOKINGS_STORAGE_KEY = BOOKINGS_KEY;

/** Device-storage scope for a signed-in resident's profile extras. */
export function accountScopeFor(profile: any): string {
  return String(profile?.id || profile?.email || 'account');
}

function readStore<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    window.localStorage.removeItem(key);
    const raw = window.sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStore(key: string, value: unknown) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be full or blocked; keep working from memory.
  }
}

export function loadDeviceBookings(): GuestBooking[] {
  if (typeof window !== 'undefined') {
    try { window.localStorage.removeItem(BOOKINGS_KEY); } catch {}
  }
  return [];
}

export function saveDeviceBookings(_list: GuestBooking[]) {
  if (typeof window !== 'undefined') {
    try { window.localStorage.removeItem(BOOKINGS_KEY); } catch {}
  }
}

/** Legacy hook: real bookings are stored strictly in Supabase database. Purges any stale device cache. */
export function addDeviceBooking(_booking: GuestBooking) {
  if (typeof window !== 'undefined') {
    try { window.localStorage.removeItem(BOOKINGS_KEY); } catch {}
  }
}

export function emptyProfile(): GuestProfile {
  return {
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    street: '',
    city: '',
    province: '',
    zip: '',
    country: 'Philippines',
    emergencyName: '',
    emergencyRelation: '',
    emergencyPhone: '',
    specialRequests: '',
    notifySms: true,
    notifyEmail: true,
    notifyOffers: false,
    memberSince: new Date().toISOString(),
  };
}

function normalizeAccount(raw: any): GuestAccount {
  return {
    isSample: Boolean(raw?.isSample),
    profile: { ...emptyProfile(), ...(raw?.profile || {}) },
    payments: Array.isArray(raw?.payments) ? raw.payments : [],
    requests: Array.isArray(raw?.requests) ? raw.requests : [],
  };
}

export function loadGuestAccount(scope: string): GuestAccount | null {
  const raw = readStore<any>(ACCOUNT_KEY_PREFIX + scope, null);
  return raw && raw.profile ? normalizeAccount(raw) : null;
}

export function saveGuestAccount(scope: string, account: GuestAccount) {
  writeStore(ACCOUNT_KEY_PREFIX + scope, account);
}

/** Removes preview bookings and the preview profile from this device. */
export function clearPreviewData() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(BOOKINGS_KEY);
    window.localStorage.removeItem(ACCOUNT_KEY_PREFIX + PREVIEW_SCOPE);
    window.sessionStorage.removeItem(BOOKINGS_KEY);
    window.sessionStorage.removeItem(ACCOUNT_KEY_PREFIX + PREVIEW_SCOPE);
  } catch {
    // Ignore blocked storage.
  }
}

export function splitName(fullName: string): { first: string; last: string } {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  return { first: parts[0] || '', last: parts.slice(1).join(' ') };
}

/**
 * Keeps the preview guest's name and contact details in step with the details used to book.
 * Sample data is replaced; details the guest already entered are never overwritten.
 */
export function rememberBookingGuest(details: { name: string; email: string; phone: string }) {
  const { first, last } = splitName(details.name);
  const current = loadGuestAccount(PREVIEW_SCOPE);
  if (!current || current.isSample) {
    saveGuestAccount(PREVIEW_SCOPE, {
      isSample: false,
      profile: { ...emptyProfile(), firstName: first, lastName: last, email: details.email, phone: details.phone },
      payments: [],
      requests: [],
    });
    return;
  }
  const p = current.profile;
  saveGuestAccount(PREVIEW_SCOPE, {
    ...current,
    profile: {
      ...p,
      firstName: p.firstName || first,
      lastName: p.lastName || last,
      email: p.email || details.email,
      phone: p.phone || details.phone,
    },
  });
}

// ---------------------------------------------------------------------------
// Preview sample data
// ---------------------------------------------------------------------------

export function createSampleAccount(): GuestAccount {
  // Preview starts empty — no mock profile or payment methods.
  return { isSample: false, profile: emptyProfile(), payments: [], requests: [] };
}

/** Preview/sample stays removed — the guest portal shows only real bookings. */
export function createSampleBookings(_rooms: Room[], _today = getManilaTodayISO()): GuestBooking[] {
  return [];
}

export function makeBookingReference(checkIn?: string | null): string {
  const year = (checkIn || getManilaTodayISO()).slice(0, 4);
  return `RV-BOL-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
}

export function makeArrivalPin(): string {
  return `#${Math.floor(1000 + Math.random() * 9000)}`;
}

// ---------------------------------------------------------------------------
// Reservation rows from the resort database
// ---------------------------------------------------------------------------

const KNOWN_STATUSES: BookingStatus[] = ['pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled', 'disputed'];

export function normalizeStatus(status: unknown): BookingStatus {
  const value = String(status || '').toLowerCase();
  if ((KNOWN_STATUSES as string[]).includes(value)) return value as BookingStatus;
  if (value === 'flagged') return 'disputed';
  if (value === 'completed') return 'checked_out';
  return 'pending';
}

function guestSplitFromNotes(notes: string, total: number) {
  const adults = Number(notes.match(/(\d+)\s+adults?/i)?.[1]) || 0;
  const children = Number(notes.match(/(\d+)\s+(?:child|children)\b/i)?.[1]) || 0;
  if (adults > 0 && adults + children === total) return { adults, children };
  return { adults: total, children: 0 };
}

/** Converts a reservation row (with optional embedded `rooms`) into a dashboard booking. */
export function mapReservationRow(row: any, rooms: Room[]): GuestBooking {
  const room = rooms.find((r) => String(r.id) === String(row.room_id));
  const notes = String(row.notes || '');
  const guests = Math.max(1, Number(row.guests) || 1);
  const { adults, children } = guestSplitFromNotes(notes, guests);
  const checkIn = String(row.check_in || '').slice(0, 10);
  const checkOut = String(row.check_out || '').slice(0, 10);
  const rate = Number(room?.rate_php || row.rooms?.rate_php) || 0;
  const total = Number(row.total_php) || 0;
  const price = rate ? computeStayPrice(rate, checkIn, checkOut) : null;
  // Only show an itemised breakdown when it adds up to what the resort recorded.
  const itemised = price && price.grandTotal === total ? price : null;
  const reference = String(row.booking_code || '').trim() || notes.match(/\bRef\s+(RV-[A-Z0-9-]+)/i)?.[1] || `RV-${String(row.id).replace(/-/g, '').slice(0, 8).toUpperCase()}`;

  return {
    id: String(row.id),
    dbId: String(row.id),
    reference,
    source: 'account',
    roomId: String(row.room_id || ''),
    roomName: String(room?.name || row.rooms?.name || 'Rock View stay').trim(),
    roomCategory: room?.category || row.rooms?.category || 'Room',
    roomImage: room?.image_url || '',
    roomCapacity: Number(room?.capacity || row.rooms?.capacity) || guests,
    rate,
    checkIn,
    checkOut,
    nights: nightsBetween(checkIn, checkOut),
    adults,
    children,
    guests,
    nightsTotal: itemised ? itemised.nightsTotal : 0,
    total,
    status: normalizeStatus(row.status),
    paymentMethod: String(row.payment_method || ''),
    paymentStatus: String(row.payment_status || 'unpaid'),
    guestName: String(row.guest_name || ''),
    guestEmail: String(row.email || row.guest_email || ''),
    guestPhone: String(row.phone || ''),
    notes,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

/** Applies the latest resort-side status and dates to a booking stored on this device. */
export function applyReservationRow(booking: GuestBooking, row: any): GuestBooking {
  const checkIn = row.check_in ? String(row.check_in).slice(0, 10) : booking.checkIn;
  const checkOut = row.check_out ? String(row.check_out).slice(0, 10) : booking.checkOut;
  return {
    ...booking,
    status: row.status ? normalizeStatus(row.status) : booking.status,
    paymentStatus: row.payment_status ? String(row.payment_status) : booking.paymentStatus,
    checkIn,
    checkOut,
    nights: nightsBetween(checkIn, checkOut),
    guests: Number(row.guests) || booking.guests,
    total: Number(row.total_php) || booking.total,
  };
}

export function stayPhase(booking: Pick<GuestBooking, 'status' | 'checkIn' | 'checkOut'>, today: string): StayPhase {
  if (booking.status === 'cancelled') return 'cancelled';
  if (booking.status === 'checked_out' || booking.checkOut < today) return 'past';
  // Only the front desk's check-in makes a guest "staying"; a confirmed booking whose date has come still awaits arrival.
  if (booking.status === 'checked_in') return 'current';
  return 'upcoming';
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function dateParts(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return { y, m, d, dow: new Date(y, m - 1, d, 12).getDay() };
}

/** "Tue, Nov 17" or "Tue, Nov 17, 2026" */
export function formatStayDate(iso: string, withYear = false): string {
  if (!iso) return '';
  const { y, m, d, dow } = dateParts(iso);
  return `${WEEKDAYS[dow]}, ${MONTHS[m - 1]} ${d}${withYear ? `, ${y}` : ''}`;
}

/** "Nov 17 – 19, 2026", "Nov 28 – Dec 2, 2026", or "Dec 30, 2026 – Jan 2, 2027" */
export function formatDateRange(checkIn: string, checkOut: string): string {
  if (!checkIn || !checkOut) return '';
  const a = dateParts(checkIn);
  const b = dateParts(checkOut);
  if (a.y !== b.y) return `${MONTHS[a.m - 1]} ${a.d}, ${a.y} – ${MONTHS[b.m - 1]} ${b.d}, ${b.y}`;
  if (a.m !== b.m) return `${MONTHS[a.m - 1]} ${a.d} – ${MONTHS[b.m - 1]} ${b.d}, ${b.y}`;
  return `${MONTHS[a.m - 1]} ${a.d} – ${b.d}, ${b.y}`;
}

export function formatPeso(amount: number): string {
  return '₱' + Math.round(amount || 0).toLocaleString('en-US');
}

export function countdownLabel(checkIn: string, today: string): string {
  const days = nightsBetween(today, checkIn);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days < 14) return `In ${days} days`;
  if (days < 60) return `In ${Math.round(days / 7)} weeks`;
  if (days < 365) return `In ${Math.round(days / 30)} months`;
  return 'In over a year';
}

export function memberSinceLabel(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return `${MONTHS_LONG[dt.getMonth()]} ${dt.getFullYear()}`;
}

export function formatRelativeTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const minutes = Math.round((Date.now() - dt.getTime()) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return `${MONTHS[dt.getMonth()]} ${dt.getDate()}, ${dt.getFullYear()}`;
}

export function greetingForNow(now = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', hourCycle: 'h23' }).format(now)
  ) % 24;
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function guestCountLabel(booking: Pick<GuestBooking, 'adults' | 'children' | 'guests'>): string {
  const { adults, children, guests } = booking;
  if (children > 0 && adults + children === guests) {
    return `${adults} adult${adults === 1 ? '' : 's'} · ${children} ${children === 1 ? 'child' : 'children'}`;
  }
  return `${guests} guest${guests === 1 ? '' : 's'}`;
}

export function paymentStatusLabel(status: string): string {
  switch (status) {
    case 'paid':
      return 'Paid in full';
    case 'refunded':
      return 'Refunded';
    case 'refund_pending':
      return 'Refund in progress';
    case 'failed':
      return 'Payment failed';
    default:
      return 'Pay at the resort';
  }
}

// ---------------------------------------------------------------------------
// Payment methods (masked metadata only)
// ---------------------------------------------------------------------------

export function detectCardBrand(digits: string): string {
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'Amex';
  if (/^35/.test(digits)) return 'JCB';
  return 'Card';
}

export function passesLuhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return digits.length >= 13 && sum % 10 === 0;
}

export function paymentDisplay(method: GuestPaymentMethod): string {
  const name = method.type === 'card' ? method.brand || 'Card' : method.label;
  return `${name} •••• ${method.last4}`;
}

/** The plain method name written to the reservation record. */
export function paymentDbLabel(method: GuestPaymentMethod): string {
  if (method.type === 'gcash') return 'GCash';
  if (method.type === 'maya') return 'Maya';
  return 'Card';
}

export function isPaymentMethodOffered(method: Pick<GuestPaymentMethod, 'type'>): boolean {
  return WALLET_PAYMENTS_ENABLED || (method.type !== 'gcash' && method.type !== 'maya');
}

// ---------------------------------------------------------------------------
// Self-cancellation window
// ---------------------------------------------------------------------------

/**
 * A guest may cancel their own booking only within this window after it was made.
 * Mirrors GUEST_CANCEL_WINDOW_MS on the server (reservations.routes.js); once it
 * passes, only the front desk / admin can cancel.
 */
export const GUEST_CANCEL_WINDOW_MS = 5 * 60 * 60 * 1000; // 5 hours

/** When the guest's self-cancellation window closes (ms since epoch), or null if the time is unknown. */
export function guestCancelDeadline(createdAt?: string): number | null {
  if (!createdAt) return null;
  const made = Date.parse(createdAt);
  return Number.isFinite(made) ? made + GUEST_CANCEL_WINDOW_MS : null;
}

/**
 * True while the guest can still self-cancel. Sample stays and bookings that never
 * reached the resort database are never cancellable here. An unknown createdAt fails
 * open so a real booking is never trapped — the server still has the final say.
 */
export function canGuestCancel(
  booking: Pick<GuestBooking, 'source' | 'dbId'>
): boolean {
  if (booking.source === 'sample') return false;
  if (!booking.dbId) return false;
  // Guests may self-cancel any upcoming stay; the refund (full or 50%) depends on timing.
  return true;
}

/** Refund a guest receives for cancelling now: 100% within the free window, else 50% (company policy). */
export function guestRefundPercent(createdAt?: string, now = Date.now()): number {
  const deadline = guestCancelDeadline(createdAt);
  if (deadline === null) return 100;
  return now <= deadline ? 100 : 50;
}

/** Short remaining-time label for the cancel window, e.g. "4h 12m left to cancel"; empty once closed. */
export function cancelWindowLabel(createdAt?: string, now = Date.now()): string {
  const deadline = guestCancelDeadline(createdAt);
  if (deadline === null) return '';
  const remaining = deadline - now;
  if (remaining <= 0) return '';
  const hours = Math.floor(remaining / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  return hours > 0 ? `${hours}h ${minutes}m left to cancel` : `${minutes}m left to cancel`;
}
