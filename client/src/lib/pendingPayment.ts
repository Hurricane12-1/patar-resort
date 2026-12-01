const STORAGE_KEY = 'rv_pending_payment_v1';

export const PENDING_PAYMENT_TTL_MS = 10 * 60 * 1000;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface PendingPayment {
  savedAt: number;
  checkIn: string;
  checkOut: string;
  selectedRoomId: string | null;
  roomIds: string[];
  roomMode: 'auto' | 'manual';
  guests: { adults: number; children: number; infants: number };
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  guestRequests: string;
  paymentChoice: string;
}

export type PendingPaymentInput = Omit<PendingPayment, 'savedAt'>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' ? value : null;
}

function readCount(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readRoomIds(record: Record<string, unknown>): string[] | null {
  const value = record.roomIds;
  if (!Array.isArray(value) || value.length === 0) return null;
  return value.every((id) => typeof id === 'string') ? (value as string[]) : null;
}

export function parsePendingPayment(raw: string | null, now: number): PendingPayment | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    console.warn('[Booking] The saved payment step could not be read.', err);
    return null;
  }
  if (!isRecord(data)) return null;

  const savedAt = readCount(data, 'savedAt');
  if (savedAt === null || savedAt > now || now - savedAt > PENDING_PAYMENT_TTL_MS) return null;

  const checkIn = readString(data, 'checkIn');
  const checkOut = readString(data, 'checkOut');
  if (checkIn === null || checkOut === null || !DATE_PATTERN.test(checkIn) || !DATE_PATTERN.test(checkOut)) return null;

  const rawRoom = data.selectedRoomId;
  const selectedRoomId = rawRoom === null ? null : typeof rawRoom === 'string' ? rawRoom : undefined;
  if (selectedRoomId === undefined) return null;

  const roomIds = readRoomIds(data);
  if (roomIds === null) return null;

  const roomModeValue = data.roomMode;
  const roomMode = roomModeValue === 'auto' || roomModeValue === 'manual' ? roomModeValue : null;
  if (roomMode === null) return null;

  const guests = data.guests;
  if (!isRecord(guests)) return null;
  const adults = readCount(guests, 'adults');
  const children = readCount(guests, 'children');
  const infants = readCount(guests, 'infants');
  if (adults === null || children === null || infants === null) return null;

  const guestName = readString(data, 'guestName');
  const guestEmail = readString(data, 'guestEmail');
  const guestPhone = readString(data, 'guestPhone');
  const guestRequests = readString(data, 'guestRequests');
  const paymentChoice = readString(data, 'paymentChoice');
  if (guestName === null || guestEmail === null || guestPhone === null || guestRequests === null || paymentChoice === null) return null;

  return {
    savedAt,
    checkIn,
    checkOut,
    selectedRoomId,
    roomIds,
    roomMode,
    guests: { adults, children, infants },
    guestName,
    guestEmail,
    guestPhone,
    guestRequests,
    paymentChoice,
  };
}

export function savePendingPayment(details: PendingPaymentInput, now: number = Date.now()): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...details, savedAt: now }));
  } catch (err) {
    console.warn('[Booking] The payment step could not be saved before sign-in.', err);
  }
}

export function readPendingPayment(now: number = Date.now()): PendingPayment | null {
  try {
    return parsePendingPayment(window.sessionStorage.getItem(STORAGE_KEY), now);
  } catch (err) {
    console.warn('[Booking] The saved payment step could not be read.', err);
    return null;
  }
}

export function clearPendingPayment(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch (err) {
    console.warn('[Booking] The saved payment step could not be cleared.', err);
  }
}
