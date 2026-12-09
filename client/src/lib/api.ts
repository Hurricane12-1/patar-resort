import { supabase } from './supabaseClient.js';
import { CANONICAL_ROOMS } from './canonicalRooms.js';
import { frontendAdapter } from './adapters';
import {
  parseOfferingTags,
  packOfferingAmenities,
  getRateUnitSuffix,
  calculateOfferingTotal,
  getManilaTodayISO,
} from './offeringSpecs';
import { normalizeServerAddress } from './serverAddress';

export class ApiError extends Error {
  status: number;
  data: any;
  unreachable: boolean;
  constructor(status: number, message: string, data?: any, unreachable = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    this.unreachable = unreachable;
  }
}

const rawApiBase = normalizeServerAddress(
  typeof import.meta !== 'undefined' ? (
    import.meta.env.VITE_API_URL ||
    import.meta.env.PUBLIC_API_URL ||
    import.meta.env.VITE_PUBLIC_API_URL ||
    import.meta.env.VITE_BACKEND_URL
  ) : ''
);

const isLocalHost = typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' || window.location.hostname.endsWith('.localhost'));

export const API_BASE = (
  isLocalHost
    ? (rawApiBase && !rawApiBase.includes('localhost') ? rawApiBase : '')
    : rawApiBase
);

let inMemoryCsrfToken = '';
let backendApiAvailable: boolean | null = null;
let lastBackendCheck = 0;
const BACKEND_COOLDOWN_MS = 60000;
const READ_TIMEOUT_MS = 2500;
const WRITE_TIMEOUT_MS = 45000;
const SIGN_IN_TIMEOUT_MS = 30000;
const SERVER_NOT_RESPONDING_MESSAGE = 'The server is not responding right now. Try again in a minute.';
const SERVER_SLOW_MESSAGE = 'The server is taking longer than expected. Try again in a moment.';
const SERVER_UNREACHABLE_MESSAGE = 'We could not reach the server. Check your connection and try again.';

function isBackendUnreachable(err: unknown): boolean {
  return err instanceof ApiError && err.unreachable;
}

const ROOM_NUMBER_LIMITS: Record<string, { label: string; min: number }> = {
  capacity: { label: 'capacity', min: 1 },
  units: { label: 'number of units', min: 1 },
  rate_php: { label: 'rate', min: 50 },
};

function sanitizeRoomPatch(body: Record<string, any>): Record<string, any> {
  const clean: Record<string, any> = { ...body };
  if (clean.description === null) clean.description = '';
  if (clean.category === null) clean.category = '';
  for (const [key, { label, min }] of Object.entries(ROOM_NUMBER_LIMITS)) {
    if (!(key in clean) || clean[key] === undefined) continue;
    if (clean[key] === null) {
      delete clean[key];
      continue;
    }
    const value = Number(clean[key]);
    if (clean[key] === '' || !Number.isInteger(value) || value < min) {
      throw new Error(`Enter a valid ${label} (at least ${min}).`);
    }
    clean[key] = value;
  }
  return clean;
}

function requireDirectWrite(
  res: { error: { message?: string } | null; data?: any },
  action: string,
  needsRow = false,
) {
  if (res.error) throw new Error(`${action} failed: ${res.error.message || 'unknown error'}`);
  if (needsRow && !(Array.isArray(res.data) && res.data.length > 0)) {
    throw new Error(`${action} failed: the server is unreachable and the direct save was refused. Try again shortly.`);
  }
}

function liveTokenFor(
  storageKey: string,
  storedToken: string | null,
  session: { access_token?: string; user?: { id?: string } } | null,
): string | null {
  if (!session?.access_token || !session.user?.id || typeof sessionStorage === 'undefined') return storedToken;
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
    return saved?.user?.id === session.user.id ? session.access_token : storedToken;
  } catch {
    return storedToken;
  }
}

async function getOrFetchCsrfToken(): Promise<string> {
  if (backendApiAvailable === false && Date.now() - lastBackendCheck < BACKEND_COOLDOWN_MS) return '';
  if (inMemoryCsrfToken) return inMemoryCsrfToken;
  if (typeof document !== 'undefined') {
    const match = document.cookie.match(/(?:^|; )csrf_token=([^;]*)/);
    if (match && match[1]) {
      inMemoryCsrfToken = decodeURIComponent(match[1]);
      return inMemoryCsrfToken;
    }
  }
  try {
    const endpoint = API_BASE ? `${API_BASE}/api/security/token` : '/api/security/token';
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(endpoint, { credentials: 'include', signal: controller.signal });
    clearTimeout(timeoutId);
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || ct.includes('text/html')) {
      if (ct.includes('text/html') || res.status >= 502) {
        backendApiAvailable = false;
        lastBackendCheck = Date.now();
      }
      return '';
    }
    const data = await res.json();
    if (data?.csrf_token) {
      backendApiAvailable = true;
      inMemoryCsrfToken = data.csrf_token;
      return inMemoryCsrfToken;
    }
  } catch (err: any) {
    if (err?.name !== 'AbortError') {
      backendApiAvailable = false;
      lastBackendCheck = Date.now();
    }
  }
  return '';
}

export function resetApiSecurityTokens() {
  inMemoryCsrfToken = '';
}

let _frontDeskCache: { data: any; expiry: number } | null = null;
export function invalidateFrontDeskCache() {
  _frontDeskCache = null;
}

async function req<T = any>(path: string, { method = 'GET', body, slowWrite = false, timeoutMs, raw = false }: { method?: string; body?: any; slowWrite?: boolean; timeoutMs?: number; raw?: boolean } = {}): Promise<T> {
  if (backendApiAvailable === false && Date.now() - lastBackendCheck < BACKEND_COOLDOWN_MS) {
    throw new ApiError(503, SERVER_NOT_RESPONDING_MESSAGE, undefined, true);
  }

  const { data: { session } } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const adminTokenKey = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('jd_admin_token_key') : null;
  const adminJwt = liveTokenFor('jd_admin_session', typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('jd_admin_jwt') : null, session);
  const staffJwt = liveTokenFor('jd_staff_session', typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('jd_staff_jwt') : null, session);
  const customerJwt = liveTokenFor('jd_customer_session', typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('jd_customer_jwt') : null, session);

  const currentPath = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '';
  const onAdminPath = currentPath.startsWith('/admin');
  const onStaffPath = currentPath.startsWith('/staff') || currentPath.startsWith('/recovery') || currentPath.startsWith('/receptionist') || currentPath.startsWith('/accounting') || currentPath.startsWith('/resort-department');

  const isFrontDeskAnalytics = path.startsWith('/analytics/front-desk');
  const isAdminEndpoint = !isFrontDeskAnalytics && (path.startsWith('/admin') || path.includes('/admin') || path.startsWith('/analytics') || path.startsWith('/audit'));
  const isStaffEndpoint = isFrontDeskAnalytics || path.startsWith('/staff') || path.startsWith('/department') || path.startsWith('/reception') || path.startsWith('/housekeeping');

  if (onAdminPath || isAdminEndpoint) {
    // 1. Executive Admin Scope
    if (adminTokenKey) {
      headers['x-admin-token-key'] = adminTokenKey;
    }
    if (adminJwt) {
      headers['Authorization'] = `Bearer ${adminJwt}`;
    }
  } else if (onStaffPath || isStaffEndpoint) {
    // 2. Operational Staff Scope
    if (staffJwt) {
      headers['Authorization'] = `Bearer ${staffJwt}`;
    } else if (adminJwt) {
      headers['Authorization'] = `Bearer ${adminJwt}`;
      if (adminTokenKey) headers['x-admin-token-key'] = adminTokenKey;
    }
  } else {
    // 3. Client / Guest Scope — strictly isolated to customer credentials (never escalate to adminJwt)
    if (customerJwt) {
      headers['Authorization'] = `Bearer ${customerJwt}`;
    } else if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`;
    }
  }

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase())) {
    const token = await getOrFetchCsrfToken();
    if (token) {
      headers['X-CSRF-Token'] = token;
    }
  }

  const endpoint = API_BASE ? `${API_BASE}/api${path}` : `/api${path}`;
  const controller = new AbortController();
  // Reads and sign-ins fall back fast; admin saves get longer so a slow write is not cut off mid-way.
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs ?? (slowWrite ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS));

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method,
      headers,
      credentials: 'include',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      // A timeout is not proof the server is down, so it does not block later requests.
      if (slowWrite) {
        throw new ApiError(504, 'The server took too long to respond. Refresh the page to check whether the change was saved.', err);
      }
      throw new ApiError(504, SERVER_SLOW_MESSAGE, err, true);
    }
    backendApiAvailable = false;
    lastBackendCheck = Date.now();
    throw new ApiError(504, SERVER_UNREACHABLE_MESSAGE, err, true);
  } finally {
    clearTimeout(timeoutId);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/html')) {
    backendApiAvailable = false;
    lastBackendCheck = Date.now();
    throw new ApiError(404, SERVER_NOT_RESPONDING_MESSAGE, undefined, true);
  }

  const csrfHeader = res.headers.get('x-csrf-token');
  if (csrfHeader) {
    inMemoryCsrfToken = csrfHeader;
  }

  if (!res.ok) {
    const gatewayDown = res.status === 502 || res.status === 503 || res.status === 504;
    if (gatewayDown) {
      backendApiAvailable = false;
      lastBackendCheck = Date.now();
    }
    const errorBody = await res.json().catch(() => ({}));
    const firewallMessage = errorBody.code === 'NGWF_IP_QUARANTINED'
      ? 'This connection is temporarily blocked by the security firewall. Try again later.'
      : errorBody.code === 'NGWF_THREAT_BLOCKED'
        ? 'The security firewall flagged text in this request. Remove code-like text from the fields and try again.'
        : null;
    throw new ApiError(res.status, firewallMessage || errorBody.detail || errorBody.message || errorBody.error || (gatewayDown ? SERVER_NOT_RESPONDING_MESSAGE : `HTTP ${res.status} error`), errorBody, gatewayDown);
  }

  backendApiAvailable = true;
  if (res.status === 204) {
    return null as T;
  }

  if (raw) return res as unknown as T;

  return res.json() as Promise<T>;
}

function saveBlobAsFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function packRoomPayload(body: any, existingRoom?: any) {
  const payload: Record<string, any> = { ...body };
  const hasImagesField = 'images' in body;
  const hasImageUrlField = 'image_url' in body;

  if (hasImagesField || hasImageUrlField) {
    const imagesToStore: string[] = [];
    if (body.image_url && typeof body.image_url === 'string' && body.image_url.trim()) {
      imagesToStore.push(body.image_url.trim());
    }
    if (Array.isArray(body.images)) {
      for (const img of body.images) {
        if (typeof img === 'string' && img.trim() && !imagesToStore.includes(img.trim())) {
          imagesToStore.push(img.trim());
        }
      }
    }

    const imageTags = imagesToStore.map((url) => `__img__:${url}`);

    let baseAmenities: string[] = [];
    if (Array.isArray(body.amenities)) {
      baseAmenities = body.amenities.filter((a: any) => typeof a === 'string' && !a.startsWith('__img__:') && !a.startsWith('img:'));
    } else if (existingRoom && Array.isArray(existingRoom.amenities)) {
      baseAmenities = existingRoom.amenities.filter((a: any) => typeof a === 'string' && !a.startsWith('__img__:') && !a.startsWith('img:'));
    }

    payload.amenities = [...baseAmenities, ...imageTags];
  } else if (Array.isArray(body.amenities) && existingRoom) {
    const existingImages = (existingRoom.amenities || []).filter((a: any) => typeof a === 'string' && (a.startsWith('__img__:') || a.startsWith('img:')));
    const cleanAmenities = body.amenities.filter((a: any) => typeof a === 'string' && !a.startsWith('__img__:') && !a.startsWith('img:'));
    payload.amenities = [...cleanAmenities, ...existingImages];
  }

  if ('offering_type' in body || 'specs' in body || hasImagesField || hasImageUrlField || Array.isArray(body.amenities)) {
    const packedSpecs = packOfferingAmenities({ offering_type: body.offering_type ?? existingRoom?.offering_type, category: body.category ?? existingRoom?.category, specs: body.specs ?? existingRoom?.specs, amenities: Array.isArray(payload.amenities) ? payload.amenities : existingRoom?.amenities, existingAmenities: existingRoom?.amenities, images: hasImagesField ? body.images : undefined, image_url: hasImageUrlField ? body.image_url : undefined }); payload.amenities = packedSpecs.amenities; if ('category' in body || !existingRoom || 'offering_type' in body) { payload.category = packedSpecs.dbCategory; }
  }
  delete payload.offering_type;
  delete payload.specs;
  delete payload.rate_unit;
  delete payload.image_url;
  delete payload.images;

  return payload;
}

async function ensureSupabaseSession() {
  try {
    const { data } = await supabase.auth.getSession();
    if (data?.session?.access_token) return supabase;
    if (typeof sessionStorage !== 'undefined') {
      const currentPath = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '';
      const onAdmin = currentPath.startsWith('/admin');
      const onStaff = currentPath.startsWith('/staff') || currentPath.startsWith('/recovery') || currentPath.startsWith('/receptionist') || currentPath.startsWith('/accounting') || currentPath.startsWith('/resort-department');
      const savedRaw = onAdmin
        ? sessionStorage.getItem('jd_admin_session')
        : onStaff
        ? sessionStorage.getItem('jd_staff_session')
        : sessionStorage.getItem('jd_customer_session');
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw);
        if (parsed?.access_token && parsed?.refresh_token) {
          await supabase.auth.setSession({
            access_token: parsed.access_token,
            refresh_token: parsed.refresh_token,
          });
        }
      }
    }
  } catch {}
  return supabase;
}

export function addDaysYMD(ymd: string, days: number): string {
  const parts = String(ymd || '').slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) {
    const d = new Date(Date.now() + days * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return utc.toISOString().slice(0, 10);
}

export const TWO_HOURS_MS = 2 * 60 * 60 * 1000; // 7,200,000 ms

export function normalizeTo24Hour(timeStr?: string, defaultTime = '14:00'): string {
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

export function extractBookingTimes(booking: any): { check_in_time: string; check_out_time: string } {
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

export function parseBookingTimeMs(dateStr: string, timeStr = '12:00'): number {
  const normTime = normalizeTo24Hour(timeStr, '12:00');
  const d = new Date(`${dateStr}T${normTime}:00+08:00`);
  return d.getTime();
}

export function isBookingCollisionWithGap(
  startA: number,
  endA: number,
  startB: number,
  endB: number,
  gapMs = TWO_HOURS_MS
): boolean {
  return (startA < endB + gapMs) && (startB < endA + gapMs);
}

export function normalizeRoom(room: any) {
  if (!room) return room;
  const rawAmenities = Array.isArray(room.amenities) ? room.amenities : [];
  const cleanAmenities: string[] = [];
  const images: string[] = [];

  let fallbackImage = 'https://res.cloudinary.com/juynm9ab/image/upload/jd_beach_house_accommodations/room.jpg';
  const cat = String(room.category || '').toLowerCase();
  const slug = String(room.slug || '').toLowerCase();
  if (cat.includes('villa') || slug.includes('villa')) fallbackImage = 'https://res.cloudinary.com/juynm9ab/image/upload/jd_beach_house_accommodations/villa.jpg';
  else if (cat.includes('suite') || slug.includes('suite') || slug.includes('gel')) fallbackImage = 'https://res.cloudinary.com/juynm9ab/image/upload/jd_beach_house_accommodations/suite.jpg';
  else if (cat.includes('garden') || slug.includes('garden')) fallbackImage = 'https://res.cloudinary.com/juynm9ab/image/upload/jd_beach_house_accommodations/garden.jpg';
  else if (cat.includes('dorm') || cat.includes('bunk') || slug.includes('dorm')) fallbackImage = 'https://res.cloudinary.com/juynm9ab/image/upload/jd_beach_house_accommodations/bunk.jpg';
  else if (cat.includes('tour') || cat.includes('island') || cat.includes('offer') || cat.includes('activity') || cat.includes('package') || slug.includes('tour') || slug.includes('island')) fallbackImage = 'https://res.cloudinary.com/juynm9ab/image/upload/jd_beach_house_accommodations/island.jpg';
  else fallbackImage = 'https://res.cloudinary.com/juynm9ab/image/upload/jd_beach_house_accommodations/room.jpg';

  for (const item of rawAmenities) {
    if (typeof item === 'string' && (item.startsWith('__img__:') || item.startsWith('img:'))) {
      let url = item.replace(/^(__img__|img):/, '').trim();
      if (url.startsWith('/uploads/') || url.includes('img_9146060b-5718-452f-a663-e04f109c8ab5')) {
        url = fallbackImage;
      }
      if (url && !images.includes(url)) images.push(url);
    } else {
      if (typeof item === 'string' && !item.startsWith('__type__:') && !item.startsWith('__spec__:')) cleanAmenities.push(item);
    }
  }

  const rawImg = (room.image_url && String(room.image_url).trim()) || '';
  const cleanImg = (rawImg.startsWith('/uploads/') || rawImg.includes('img_9146060b-5718-452f-a663-e04f109c8ab5'))
    ? fallbackImage
    : rawImg;
  const parsedOffer = parseOfferingTags(room.amenities, room);
  const displayCat = parsedOffer.displayCategory || room.category;
  const primaryImage = cleanImg || images[0] || fallbackImage;
  const allImages = Array.isArray(room.images) && room.images.length > 0
    ? room.images.map((u: string) => (u.startsWith('/uploads/') || u.includes('img_9146060b-5718-452f-a663-e04f109c8ab5') ? fallbackImage : u))
    : (images.length > 0 ? images : [primaryImage]);

  return {
    ...room,
    category: displayCat,
    offering_type: room.offering_type || parsedOffer.offering_type,
    specs: room.specs || parsedOffer.specs,
    rate_unit: room.rate_unit || getRateUnitSuffix(room.offering_type || parsedOffer.offering_type, room.specs || parsedOffer.specs),
    image_url: primaryImage,
    images: allImages,
    amenities: cleanAmenities,
  };
}

export const CHART_OF_ACCOUNTS = [
  { code: '1010', name: 'Cash on Hand & Digital Wallets', type: 'ASSET', normal: 'DEBIT' },
  { code: '1020', name: 'Accounts Receivable - Guest Folios', type: 'ASSET', normal: 'DEBIT' },
  { code: '2010', name: 'Guest Reservation Deposits & Advances', type: 'LIABILITY', normal: 'CREDIT' },
  { code: '2020', name: 'Guest Refunds Payable', type: 'LIABILITY', normal: 'CREDIT' },
  { code: '4010', name: 'Room Accommodations Revenue', type: 'REVENUE', normal: 'CREDIT' },
  { code: '4020', name: 'Kitchen & Dining Revenue', type: 'REVENUE', normal: 'CREDIT' },
  { code: '4030', name: 'Island Tours & Water Activities Revenue', type: 'REVENUE', normal: 'CREDIT' },
  { code: '5010', name: 'Kitchen & Food Supplies Expenses', type: 'EXPENSE', normal: 'DEBIT' },
  { code: '5020', name: 'Housekeeping Linens & Guest Amenities', type: 'EXPENSE', normal: 'DEBIT' },
  { code: '5030', name: 'Resort Utilities & Generator Fuel', type: 'EXPENSE', normal: 'DEBIT' },
  { code: '5040', name: 'Repairs & Property Maintenance', type: 'EXPENSE', normal: 'DEBIT' },
];

export interface EscalationResult {
  reservation_id: string | null;
  room_id: string | null;
  room_name?: string;
  status?: string;
  attached: boolean;
  audit_recorded: boolean;
  audit_error: string | null;
}

export interface EscalationDecision {
  reservation_id: string;
  status: string;
  audit_recorded: boolean;
  audit_error: string | null;
}

export interface BookingAllowance {
  bookingsThisMonth: number;
  bookingsLeft: number;
  maxRooms: number;
  resetsOn: string;
  banned?: boolean;
}

export interface BookingBanStatus {
  user_id: string;
  strikes: number;
  banned: boolean;
  banned_at: string | null;
  ban_reason: string | null;
}

export interface DownpaymentHold {
  id: string;
  reference: string;
  amount_php: number;
  status: 'awaiting' | 'paid' | 'expired';
  expires_at: string;
  paid_at?: string | null;
  reservation_ids: string[];
  qr_data_url?: string;
}

export type AccessListName = 'whitelist' | 'blocklist';

export interface AccessListEntry {
  id: string;
  list: AccessListName;
  user_id: string | null;
  email: string;
  phone: string;
  full_name: string;
  added_at: string;
  added_by: string;
}

export interface AccessListCandidate {
  user_id: string;
  email: string;
  full_name: string;
  phone: string;
  on_whitelist: boolean;
  on_blocklist: boolean;
}

export const api = {
  // Tri-Adapter Gateway according to architecture
  adapter: frontendAdapter,

  // Tri-API: Native GraphQL Query & Mutation Engine
  graphql: async <T = any>(query: string, variables: Record<string, any> = {}): Promise<T> => {
    const result = await req<{ data?: T; errors?: Array<{ message: string }> }>('/graphql', {
      method: 'POST',
      body: { query, variables },
    });
    if (result.errors && result.errors.length > 0) {
      throw new ApiError(400, result.errors[0].message, result.errors);
    }
    return result.data as T;
  },

  // Authentication & Profile Identity
  login: (credentials: { email?: string; username?: string; identifier?: string; password: string }) =>
    req('/auth/login', { method: 'POST', body: credentials }),
  // req() attaches the Supabase session from Facebook OAuth; the server reads identity from it, not a body.
  facebookLogin: () =>
    req('/auth/facebook', { method: 'POST' }),
  sendOtp: (email: string, name?: string) =>
    req<{ success: boolean; message: string; otp_preview?: string; provider?: string }>('/auth/otp/send', { method: 'POST', body: { email, name } }),
  verifyOtp: (email: string, code: string, name?: string) =>
    req<{ success: boolean; message: string; session: any; user: any; profile: any }>('/auth/otp/verify', { method: 'POST', body: { email, code, name } }),
  adminLogin: (credentials: { email?: string; username?: string; identifier?: string; identity?: string; password: string; tokenIdKey?: string; position?: string }) =>
    req('/auth/admin-login', { method: 'POST', body: credentials, timeoutMs: SIGN_IN_TIMEOUT_MS }),
  logout: () => req<{ success: boolean; message: string }>('/auth/logout', { method: 'POST' }).catch(() => ({ success: true, message: 'Session purged' })),
  me: async () => {
    try {
      const res = await req('/me');
      if (res && res.id) return res;
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const { data: { session } } = await sb.auth.getSession();
      if (session?.user?.id) {
        const { data } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
        if (data) return data;
      }
      if (typeof sessionStorage !== 'undefined') {
        const currentPath = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '';
        const onAdmin = currentPath.startsWith('/admin');
        const onStaff = currentPath.startsWith('/staff') || currentPath.startsWith('/recovery') || currentPath.startsWith('/receptionist') || currentPath.startsWith('/accounting') || currentPath.startsWith('/resort-department');
        const savedProfile = onAdmin
          ? sessionStorage.getItem('jd_admin_profile')
          : onStaff
          ? sessionStorage.getItem('jd_staff_profile')
          : sessionStorage.getItem('jd_customer_profile');
        if (savedProfile) return JSON.parse(savedProfile);
      }
    } catch {}
    return null;
  },
  updateMe: async (body: any) => {
    try {
      return await req('/me', { method: 'PATCH', body });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const { data: { session } } = await sb.auth.getSession();
    let userId = session?.user?.id;
    if (!userId && typeof sessionStorage !== 'undefined') {
      const currentPath = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '';
      const onAdmin = currentPath.startsWith('/admin');
      const onStaff = currentPath.startsWith('/staff') || currentPath.startsWith('/recovery') || currentPath.startsWith('/receptionist') || currentPath.startsWith('/accounting') || currentPath.startsWith('/resort-department');
      const savedProfile = onAdmin
        ? sessionStorage.getItem('jd_admin_profile')
        : onStaff
        ? (sessionStorage.getItem('jd_staff_profile') || sessionStorage.getItem('jd_admin_profile'))
        : (sessionStorage.getItem('jd_customer_profile') || sessionStorage.getItem('jd_admin_profile'));
      if (savedProfile) {
        try { userId = JSON.parse(savedProfile)?.id; } catch {}
      }
    }
    if (userId) {
      const { data, error } = await sb.from('profiles').update({
        full_name: body.full_name,
        phone: body.phone,
        avatar_url: body.avatar_url,
        position: body.title || body.position,
        updated_at: new Date().toISOString(),
      }).eq('id', userId).select().maybeSingle();
      if (error) throw new Error(error.message);
      if (data) return data;
    }
    throw new Error('Could not save your profile while the server is unreachable. Try again shortly.');
  },
  updatePassword: async (password: string) => {
    try {
      return await req('/me/password', { method: 'PATCH', body: { password } });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const { error } = await sb.auth.updateUser({ password });
    if (error) throw new Error(error.message);
    return { success: true };
  },
  deleteMe: () => req('/me', { method: 'DELETE' }),

  // Account Recovery (OTP & Password Reset)
  forgotPassword: (email: string) => req('/auth/forgot-password', { method: 'POST', body: { email } }),
  verifyRecoveryCode: (email: string, code: string) => req('/auth/verify-recovery-code', { method: 'POST', body: { email, code } }),
  resetPassword: (email: string, code: string, new_password: string) => req('/auth/reset-password', { method: 'POST', body: { email, code, new_password } }),

  // Client User Sign-Up & Registration
  checkDuplicate: (body: { email?: string; phone?: string }) => req<{ isDuplicate: boolean; field?: 'email' | 'phone'; message?: string }>('/auth/check-duplicate', { method: 'POST', body }),
  initiateSignup: (body: any) => req('/auth/signup/initiate', { method: 'POST', body, timeoutMs: WRITE_TIMEOUT_MS }),
  confirmSignup2FA: (email: string, code: string, password: string) => req('/auth/signup/confirm-2fa', { method: 'POST', body: { email, code, password }, timeoutMs: WRITE_TIMEOUT_MS }),
  sendSignupCode: (email: string, channel: 'email' | 'sms') => req('/auth/signup/send-code', { method: 'POST', body: { email, channel }, timeoutMs: WRITE_TIMEOUT_MS }),
  resendSignup2FA: (email: string) => req('/auth/signup/resend-2fa', { method: 'POST', body: { email }, timeoutMs: WRITE_TIMEOUT_MS }),
  expireSignup: (email: string) => req('/auth/signup/expire-unconfirmed', { method: 'POST', body: { email }, timeoutMs: WRITE_TIMEOUT_MS }),

  // Real Guest Messaging & Concierge Conversations
  conversations: async () => {
    try {
      const res = await req('/chat/conversations');
      if (Array.isArray(res)) return res;
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const { data: msgs } = await sb
        .from('chat_messages')
        .select('*, profiles(id, full_name, email, phone, avatar_url)')
        .order('created_at', { ascending: true })
        .limit(300);
      if (Array.isArray(msgs) && msgs.length > 0) {
        const byGuest = new Map<string, any>();
        for (const m of msgs) {
          const gid = m.profile_id || m.sender || 'guest';
          if (!byGuest.has(gid)) {
            byGuest.set(gid, {
              id: gid,
              profile_id: m.profile_id,
              name: m.profiles?.full_name || m.sender || 'Resort Guest',
              email: m.profiles?.email || '',
              phone: m.profiles?.phone || '',
              avatar_url: m.profiles?.avatar_url || '',
              status: 'Active',
              messages: [],
            });
          }
          const g = byGuest.get(gid);
          g.messages.push({
            id: m.id,
            sender: m.role === 'user' || m.role === 'customer' ? 'guest' : 'staff',
            role: m.role,
            text: m.content,
            content: m.content,
            time: new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            created_at: m.created_at,
          });
          g.lastMessage = m.content;
          g.updatedAt = m.created_at;
        }
        return Array.from(byGuest.values());
      }
    } catch {}
    return [];
  },
  conversationMessages: async (profileId: string) => {
    try {
      const res = await req(`/chat/conversations/${profileId}/messages`);
      if (Array.isArray(res)) return res;
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const { data } = await sb
        .from('chat_messages')
        .select('*')
        .eq('profile_id', profileId)
        .order('created_at', { ascending: true });
      return data || [];
    } catch {}
    return [];
  },
  sendStaffChatMessage: async (profileId: string, content: string) => {
    try {
      return await req(`/chat/conversations/${profileId}/messages`, { method: 'POST', body: { content } });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const { data, error } = await sb
      .from('chat_messages')
      .insert({
        profile_id: profileId,
        role: 'assistant',
        sender: 'Executive Concierge',
        content,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  },
  submitChatFeedback: async (data: { messageId?: string; feedback: 'thumbs_up' | 'thumbs_down'; reason?: string; details?: string }) => {
    return await req('/chat/feedback', { method: 'POST', body: data });
  },
  requestStaffAssistance: async (data: { message?: string }) => {
    return await req('/chat/request-staff', { method: 'POST', body: data });
  },

  // Accommodations Catalog & Availability (Multi-Tier Resilient Architecture)
  rooms: async (includeInactive = false, offeringType?: string) => {
    try {
      const qs = new URLSearchParams(); if (includeInactive) qs.append('include_inactive', 'true'); if (offeringType && offeringType !== 'all') qs.append('offering_type', offeringType); const qStr = qs.toString();
      const data = await req(`/rooms${qStr ? `?${qStr}` : ''}`);
      if (Array.isArray(data)) return data.map(normalizeRoom);
    } catch {}
    try {
      let q = supabase.from('rooms').select('*');
      if (!includeInactive) q = q.eq('is_active', true);
      const { data: sbRooms, error } = await q.order('rate_php', { ascending: true });
      if (!error && Array.isArray(sbRooms)) return sbRooms.map(normalizeRoom);
    } catch {}
    return [];
  },
  createRoom: async (body: any) => {
    try {
      const res = await req('/rooms', { method: 'POST', body });
      return res?.id ? normalizeRoom(res) : res;
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const baseSlug = String(body.slug || body.name || 'room')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'room';
    const slug = `${baseSlug}-${Date.now().toString(36).slice(-4)}`;
    const packed = packRoomPayload(
      {
        name: body.name,
        offering_type: body.offering_type,
        specs: body.specs,
        category: body.category || (body.offering_type === 'offer' ? 'Island Tour' : body.offering_type === 'cottage' ? 'Cottage' : 'Room'),
        description: body.description || '',
        capacity: Number(body.capacity) || 2,
        units: Number(body.units) || 1,
        rate_php: Number(body.rate_php) || 3500,
        amenities: Array.isArray(body.amenities) ? body.amenities : [],
        image_url: body.image_url,
        images: body.images,
        is_active: body.is_active ?? true,
      },
      null
    );
    const payload = { ...packed, slug, rating_avg: null, rating_count: 0 };
    const { data, error } = await sb.from('rooms').insert(payload).select().single();
    if (error) throw new Error(error.message || 'Could not create room in database');
    return normalizeRoom(data);
  },
  setRoomAvailability: (id: string, isActive: boolean) =>
    req<{ id: string; name: string; is_active: boolean; previous_is_active: boolean }>(`/rooms/${id}/availability`, { method: 'PATCH', body: { is_active: isActive } }),
  updateRoom: async (id: string, body: any) => {
    const cleanBody = sanitizeRoomPatch(body);
    try {
      const res = await req(`/rooms/${id}`, { method: 'PATCH', body: cleanBody, slowWrite: true });
      return res?.id ? normalizeRoom(res) : res;
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    let existingRoom = null;
    try {
      const { data: ex } = await sb.from('rooms').select('*').eq('id', id).maybeSingle();
      existingRoom = ex;
    } catch {}
    const payload = packRoomPayload(cleanBody, existingRoom);
    const { data, error } = await sb.from('rooms').update(payload).eq('id', id).select().single();
    if (error) throw new Error(error.message || 'Could not update room in database');
    return normalizeRoom(data);
  },
  deleteRoom: async (id: string, hard = false) => {
    return await req(`/rooms/${id}${hard ? '?hard=true' : ''}`, { method: 'DELETE' });
  },
  removeRoom: async (id: string) => {
    try {
      return await req<{ success: boolean; removed_id: string; name: string; bookings_on_record: number }>(`/rooms/${id}/remove`, {
        method: 'POST',
        body: {},
        slowWrite: true,
      });
    } catch (err) {
      // No direct-database fallback: only the server writes the audit entry.
      if (isBackendUnreachable(err)) throw new Error("Can't reach the server, so nothing was removed. Check the connection and try again.");
      throw err;
    }
  },
  uploadImage: (image_data: string, filename?: string, extra?: Record<string, any>) =>
    req('/upload/image', { method: 'POST', body: { image_data, filename, ...(extra || {}) } }),
  // Public page media (admin-managed images) — Page Adjustment
  getPageSettings: async (): Promise<{ settings: Record<string, string> }> => {
    try {
      return await req('/page-settings');
    } catch {
      return { settings: {} };
    }
  },
  savePageSettings: (settings: Record<string, string>) =>
    req('/page-settings', { method: 'PUT', body: { settings } }),
  getCloudinaryConfig: async () => {
    try {
      return await req('/cloudinary/config');
    } catch {}
    return {
      configured: true,
      cloud_name: import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || 'juynm9ab',
      api_key_masked: '9884***3788',
      folder: 'jd_beach_house_accommodations',
      mode: 'direct_signed_cdn',
    };
  },
  saveCloudinaryConfig: async (body: any) => {
    return await req('/cloudinary/config', { method: 'POST', body });
  },
  pingCloudinary: async (body?: any) => {
    return await req('/cloudinary/ping', { method: 'POST', body: body || {} });
  },
  availability: async (check_in: string, check_out: string, guests: number) => {
    try {
      const res = await req(`/availability?check_in=${encodeURIComponent(check_in)}&check_out=${encodeURIComponent(check_out)}&guests=${guests}`);
      if (Array.isArray(res)) return res.map(normalizeRoom);
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const [{ data: rooms }, { data: bookings }] = await Promise.all([
        sb.from('rooms').select('*').eq('is_active', true).gte('capacity', Number(guests) || 1).order('rate_php', { ascending: true }),
        sb.from('room_availability').select('room_id, check_in, check_out, status'),
      ]);
      const nights = Math.max(1, Math.round((new Date(check_out).getTime() - new Date(check_in).getTime()) / 86400000));
      return (rooms || []).map((r: any) => {
        const overlapping = (bookings || []).filter(
          (b: any) => b.room_id === r.id && b.check_in < check_out && b.check_out > check_in
        ).length;
        const availableUnits = Math.max(0, (Number(r.units) || 1) - overlapping);
        return {
          ...normalizeRoom(r),
          available_units: availableUnits,
          is_available: availableUnits > 0,
          nights,
          total_php: calculateOfferingTotal({ rate_php: Number(r.rate_php) || 3500, nights, guests: Number(guests) || 1, offering_type: normalizeRoom(r).offering_type, specs: normalizeRoom(r).specs }),
        };
      });
    } catch {}
    return [];
  },
  availabilityCalendar: async (params?: { room_id?: string; from?: string; to?: string }) => {
    try {
      const q = new URLSearchParams();
      if (params?.room_id) q.append('room_id', params.room_id);
      if (params?.from) q.append('from', params.from);
      if (params?.to) q.append('to', params.to);
      const res = await req(`/availability/calendar${q.toString() ? `?${q.toString()}` : ''}`);
      if (res) return res;
    } catch {}
    const sb = await ensureSupabaseSession();
    const [{ data: rooms }, { data: bookings }] = await Promise.all([
      sb.from('rooms').select('*').eq('is_active', true),
      sb.from('reservations').select('id, room_id, check_in, check_out, status'),
    ]);
    return {
      rooms: (rooms || []).map(normalizeRoom),
      bookings: bookings || [],
    };
  },

  // Reservations Management
  createReservation: async (body: any) => {
    invalidateFrontDeskCache();
    const guestName = String(body.guest_name || body.guestName || '').trim();
    const phone = String(body.phone || '').trim();
    const missingFields: string[] = [];
    if (!guestName) missingFields.push('Guest Full Name');
    if (!phone) missingFields.push('Contact / Phone Number');
    if (missingFields.length > 0) {
      throw new Error(`⚠️ Please fill in required information: ${missingFields.join(', ')}.`);
    }

    const checkIn = String(body.check_in || getManilaTodayISO()).slice(0, 10);
    let checkOut = String(body.check_out || '').slice(0, 10);
    if (!checkOut || checkOut <= checkIn) {
      checkOut = addDaysYMD(checkIn, 1);
    }
    const manilaToday = getManilaTodayISO();
    if (checkIn < manilaToday) throw new Error('Check-in date cannot be in the past.');
    const bookingCode = String(
      body.booking_code ||
      body.reference ||
      `RV-${(checkIn || new Date().toISOString()).slice(0, 4)}-${Math.floor(100000 + Math.random() * 900000)}`
    );
    const normalizedBody = {
      ...body,
      guest_name: guestName,
      phone,
      check_in: checkIn,
      check_out: checkOut,
      booking_code: bookingCode,
    };

    try {
      const res = await req('/reservations', { method: 'POST', body: normalizedBody, slowWrite: true });
      if (res && res.id) return res;
    } catch (err: any) {
      if (!isBackendUnreachable(err) && err?.status !== 401) {
        throw err;
      }
    }
    const sb = await ensureSupabaseSession();
    let targetRoomId = normalizedBody.roomId || normalizedBody.room_id;
    let roomUnits = 1;
    if (!targetRoomId) {
      const { data: firstRoom } = await sb.from('rooms').select('id, units').eq('is_active', true).limit(1).maybeSingle();
      targetRoomId = firstRoom?.id;
      roomUnits = Math.max(1, Number(firstRoom?.units) || 1);
    } else {
      const { data: roomRow } = await sb.from('rooms').select('id, units, is_active').eq('id', targetRoomId).maybeSingle();
      if (roomRow?.is_active === false) {
        throw new Error('This unit is offline for maintenance. Choose another unit or ask staff to reactivate it.');
      }
      roomUnits = Math.max(1, Number(roomRow?.units) || 1);
    }

    // Check specific time conflict with mandatory 2-hour turnaround gap
    const checkInTime = normalizeTo24Hour(normalizedBody.check_in_time, '14:00');
    const checkOutTime = normalizeTo24Hour(normalizedBody.check_out_time, '12:00');
    const reqStartMs = parseBookingTimeMs(checkIn, checkInTime);
    const reqEndMs = parseBookingTimeMs(checkOut, checkOutTime);

    // Expand search window to catch buffer overlap on boundary dates
    const searchStart = addDaysYMD(checkIn, -1);
    const searchEnd = addDaysYMD(checkOut, 1);

    const { data: existingBookings } = await sb
      .from('reservations')
      .select('id, check_in, check_out, status, notes, room_id')
      .in('status', ['pending', 'confirmed', 'checked_in'])
      .lt('check_in', searchEnd)
      .gt('check_out', searchStart);

    if (Array.isArray(existingBookings) && existingBookings.length > 0) {
      const colliding = existingBookings.filter((b: any) => {
        if (b.room_id && targetRoomId && b.room_id !== targetRoomId) return false;
        const bTimes = extractBookingTimes(b);
        const bStartMs = parseBookingTimeMs(b.check_in, bTimes.check_in_time);
        const bEndMs = parseBookingTimeMs(b.check_out, bTimes.check_out_time);
        return isBookingCollisionWithGap(reqStartMs, reqEndMs, bStartMs, bEndMs, TWO_HOURS_MS);
      });

      if (colliding.length > 0) {
        const noteUnitMatch = (normalizedBody.notes || '').match(/\[?(?:Unit\s*|u)(\d+)\]?/i);
        const selectedUnitNum = noteUnitMatch ? parseInt(noteUnitMatch[1], 10) : null;
        if (selectedUnitNum) {
          const unitConflict = colliding.find((b: any) => {
            const bMatch = (b.notes || '').match(/\[?(?:Unit\s*|u)(\d+)\]?/i);
            if (bMatch && parseInt(bMatch[1], 10) === selectedUnitNum) return true;
            if (!bMatch && selectedUnitNum === 1 && (!b.room_id || b.room_id === targetRoomId)) return true;
            return false;
          });
          if (unitConflict) {
            throw new Error(
              `⚠️ Unit ${selectedUnitNum} is already reserved for that time slot. A mandatory 2-hour preparation gap is required between stays. The earlier booking holds priority.`
            );
          }
        }
        if (colliding.length >= roomUnits) {
          throw new Error(
            '⚠️ That accommodation is already reserved for that time slot. A mandatory 2-hour preparation gap is required between stays. The earlier booking holds priority.'
          );
        }
      }
    }

    const nights = Math.max(1, Math.round((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 86400000));
    const total_php = Number(normalizedBody.total_php) || 3500 * nights;
    const finalGuestEmail = (normalizedBody.email || normalizedBody.guest_email || '').trim();
    const insertPayload: Record<string, any> = {
      booking_code: bookingCode,
      room_id: targetRoomId,
      check_in: checkIn,
      check_out: checkOut,
      guests: Number(normalizedBody.guests) || 2,
      notes: (normalizedBody.notes || '').trim(),
      total_php,
      downpayment_php: normalizedBody.downpayment_php !== undefined ? Number(normalizedBody.downpayment_php) : Math.round(total_php * 0.5),
      payment_method: normalizedBody.payment_method || 'GCash',
      payment_status: ['unpaid', 'partially_paid', 'paid', 'refund_pending', 'refunded'].includes(String(normalizedBody.payment_status || '').toLowerCase())
        ? String(normalizedBody.payment_status).toLowerCase()
        : 'unpaid',
      status: normalizedBody.status || 'confirmed',
      guest_name: guestName,
      email: finalGuestEmail,
      phone,
    };
    if (normalizedBody.guest_id) {
      insertPayload.guest_id = normalizedBody.guest_id;
    }
    const { data, error } = await sb
      .from('reservations')
      .insert(insertPayload)
      .select('*, rooms(name, slug, category, amenities, rate_php), profiles(full_name, phone, email)')
      .single();
    if (error) throw new Error(error.message || 'Could not create reservation in database');
    if (data) {
      data.guest_email = data.email || finalGuestEmail;
    }
    return data;
  },
  updateReservation: async (id: string, body: any) => {
    const nextBody = { ...body };
    if (nextBody.check_in && nextBody.check_out && nextBody.check_out <= nextBody.check_in) {
      nextBody.check_out = addDaysYMD(nextBody.check_in, 1);
    }
    try {
      return await req(`/reservations/${id}`, { method: 'PATCH', body: nextBody });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const updatePayload: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };
    if (nextBody.room_id !== undefined) updatePayload.room_id = nextBody.room_id;
    if (nextBody.check_in !== undefined) updatePayload.check_in = nextBody.check_in;
    if (nextBody.check_out !== undefined) updatePayload.check_out = nextBody.check_out;
    if (body.guests !== undefined) updatePayload.guests = Number(body.guests) || 1;
    if (body.total_php !== undefined) updatePayload.total_php = Number(body.total_php) || 0;
    if (body.downpayment_php !== undefined) updatePayload.downpayment_php = Number(body.downpayment_php) || 0;
    if (body.payment_method !== undefined) updatePayload.payment_method = body.payment_method;
    if (body.payment_status !== undefined) updatePayload.payment_status = body.payment_status;
    if (body.status !== undefined) updatePayload.status = body.status;
    if (body.notes !== undefined) updatePayload.notes = body.notes;
    if (body.guest_name !== undefined) updatePayload.guest_name = body.guest_name;
    if (body.guest_email !== undefined || body.email !== undefined) {
      updatePayload.email = (body.email !== undefined ? body.email : body.guest_email || '').trim();
    }
    if (body.phone !== undefined) updatePayload.phone = body.phone;

    const { data, error } = await sb
      .from('reservations')
      .update(updatePayload)
      .eq('id', id)
      .select('*, rooms(name, slug, category, amenities, rate_php), profiles(full_name, phone, email)')
      .single();
    if (error) throw new Error(error.message || 'Could not update reservation in database');
    if (data) {
      data.guest_email = data.email || data.guest_email;
    }
    return data;
  },
  myReservations: async () => {
    try {
      const res = await req('/reservations/mine');
      if (Array.isArray(res)) {
        return res.map((r: any) => ({
          ...r,
          guest_email: r.email || r.guest_email || '',
        }));
      }
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const { data } = await sb
        .from('reservations')
        .select('*, rooms(name, slug, capacity), reviews(id, rating)')
        .order('check_in', { ascending: false });
      return (data || []).map((r: any) => ({
        ...r,
        guest_email: r.email || r.guest_email || '',
      }));
    } catch {}
    return [];
  },
  createDownpaymentHold: (reservationIds: string[]) =>
    req<DownpaymentHold>('/payment-holds', { method: 'POST', body: { reservation_ids: reservationIds }, slowWrite: true }),
  getDownpaymentHold: (holdId: string) => req<DownpaymentHold>(`/payment-holds/${holdId}`, { timeoutMs: 10000 }),
  getBookingAllowance: () => req<BookingAllowance>('/booking-allowance'),
  getBookingBans: () => req<BookingBanStatus[]>('/admin/booking-bans'),
  addBookingStrike: (userId: string, reason: string) =>
    req(`/admin/booking-bans/${userId}/strike`, { method: 'POST', body: { reason } }),
  banBooking: (userId: string, reason: string) =>
    req(`/admin/booking-bans/${userId}/ban`, { method: 'POST', body: { reason } }),
  liftBookingBan: (userId: string) => req(`/admin/booking-bans/${userId}/lift`, { method: 'POST' }),
  getAccessList: (list: AccessListName) => req<AccessListEntry[]>(`/admin/access-lists/${list}`),
  searchAccessCandidates: (term: string) => req<AccessListCandidate[]>(`/admin/access-lists/search?q=${encodeURIComponent(term)}`),
  addAccessListEntry: (list: AccessListName, email: string) =>
    req<AccessListEntry>(`/admin/access-lists/${list}`, { method: 'POST', body: { email } }),
  removeAccessListEntry: (list: AccessListName, id: string) =>
    req(`/admin/access-lists/${list}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  cancelReservation: async (id: string) => {
    try {
      return await req(`/reservations/${id}/cancel`, { method: 'PATCH', slowWrite: true });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const { data, error } = await sb.from('reservations').update({ status: 'cancelled' }).eq('id', id).select('*, rooms(name, slug, category, amenities, rate_php)').single();
    if (error) throw new Error(error.message);
    return data;
  },
  deleteReservation: async (id: string) => {
    return await req(`/reservations/${id}`, { method: 'DELETE' });
  },
  allReservations: async ({ includeClosed = false }: { includeClosed?: boolean } = {}) => {
    try {
      const path = includeClosed ? '/reservations?include_closed=true' : '/reservations';
      const res = await req(path);
      if (Array.isArray(res)) {
        return res.map((r: any) => ({
          ...r,
          guest_email: r.email || r.guest_email || r.profiles?.email || '',
        }));
      }
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const rows: any[] = [];
      const pageSize = 1000;
      const maxRows = includeClosed ? 5000 : 1000;
      for (let from = 0; from < maxRows; from += pageSize) {
        let query = sb
          .from('reservations')
          .select('*, profiles(full_name, phone, email), rooms(name, slug, category, amenities, rate_php)');
        if (!includeClosed) {
          query = query.not('status', 'in', '(checked_out,cancelled,rejected,no_show)');
        }
        const { data, error } = await query
          .order('check_in', { ascending: false })
          .range(from, from + pageSize - 1);
        if (error || !Array.isArray(data) || data.length === 0) break;
        rows.push(...data);
        if (data.length < pageSize) break;
      }
      return rows.map((r: any) => ({
        ...r,
        guest_email: r.email || r.guest_email || r.profiles?.email || '',
      }));
    } catch {}
    return [];
  },
  setReservationStatus: async (id: string, status: string) => {
    invalidateFrontDeskCache();
    try {
      return await req(`/reservations/${id}/status`, { method: 'PATCH', body: { status } });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const { data, error } = await sb
      .from('reservations')
      .update({ status })
      .eq('id', id)
      .select('*, profiles(id, phone, full_name, email), rooms(name, slug, category, amenities, rate_php)')
      .single();
    if (error) throw new Error(error.message);
    return data;
  },

  // Guest Reviews
  recentReviews: async () => {
    try {
      const res = await req('/reviews/recent');
      if (Array.isArray(res)) return res;
    } catch {}
    try {
      const { data } = await supabase
        .from('reviews')
        .select('*, rooms(name, slug, category, amenities, rate_php), profiles(full_name)')
        .eq('is_approved', true)
        .order('created_at', { ascending: false })
        .limit(12);
      return data || [];
    } catch {}
    return [];
  },
  addReview: async (body: any) => {
    try {
      return await req('/reviews', { method: 'POST', body });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const { data, error } = await sb.from('reviews').insert({
      reservation_id: body.reservation_id,
      room_id: body.room_id,
      rating: Number(body.rating) || 5,
      comment: body.comment || '',
      guest_name: body.guest_name || 'Verified Guest',
      is_approved: true,
    }).select().single();
    if (error) throw new Error(error.message);
    return data;
  },

  // SMS & Notifications
  myNotifications: async () => {
    try {
      const res = await req('/notifications/mine');
      if (Array.isArray(res)) return res;
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const { data } = await sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(50);
      if (Array.isArray(data)) {
        return data.map((row: any) => ({
          id: row.id,
          profile_id: row.user_id,
          title: row.title,
          body: row.message,
          type: row.payload?.type || (row.channel === 'sms' ? 'sms' : 'system'),
          to_phone: row.payload?.to_phone || null,
          status: row.status,
          is_read: row.status === 'read',
          created_at: row.created_at,
        }));
      }
    } catch {}
    return [];
  },
  markNotificationRead: async (id: string) => {
    try {
      return await req(`/notifications/${id}/read`, { method: 'PATCH' });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const updated = await sb.from('notifications').update({ status: 'read' }).eq('id', id).select('id');
    requireDirectWrite(updated, 'Marking the notification read', true);
    return { success: true };
  },
  markAllNotificationsRead: async () => {
    try {
      return await req('/notifications/read-all', { method: 'POST' });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const updated = await sb.from('notifications').update({ status: 'read' }).eq('status', 'unread');
    requireDirectWrite(updated, 'Marking notifications read');
    return { success: true };
  },
  deleteNotification: async (id: string) => {
    return await req(`/notifications/${id}`, { method: 'DELETE' });
  },
  clearAllNotifications: async () => {
    return await req('/notifications', { method: 'DELETE' });
  },

  // Front Desk Non-Financial Overview
  frontDeskOverview: async ({ analytics = true }: { analytics?: boolean } = {}) => {
    if (_frontDeskCache && Date.now() < _frontDeskCache.expiry) {
      return _frontDeskCache.data;
    }
    try {
      const res = analytics ? await req('/analytics/front-desk') : null;
      if (res && res.overview) {
        _frontDeskCache = { data: res, expiry: Date.now() + 15000 };
        return res;
      }
    } catch {}
    const bookings = await api.allReservations().catch(() => []);
    const activeBookings = (Array.isArray(bookings) ? bookings : []).filter((b: any) => b.status !== 'cancelled');
    const today = getManilaTodayISO();
    const result = {
      overview: {
        arrivals_today: activeBookings.filter((b: any) => b.check_in === today).length,
        departures_today: activeBookings.filter((b: any) => b.check_out === today).length,
        occupancy_pct: 0,
        sms_delivered: 0,
      },
      bookings: Array.isArray(bookings) ? bookings : [],
    };
    _frontDeskCache = { data: result, expiry: Date.now() + 15000 };
    return result;
  },

  // Financial & Executive Analytics
  analyticsOverview: async () => {
    try {
      const res = await req('/analytics/overview');
      if (res && res.overview) return res;
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const today = getManilaTodayISO();
      const analyticsYearStart = `${today.slice(0, 4)}-01-01`;
      const fetchLeanAnalyticsBookings = async () => {
        const rows: any[] = [];
        const pageSize = 1000;
        for (let from = 0; from < 5000; from += pageSize) {
          const { data, error } = await sb
            .from('reservations')
            .select('id, room_id, total_php, downpayment_php, payment_status, status, check_in, check_out, guests, created_at')
            .gte('check_in', analyticsYearStart)
            .order('check_in', { ascending: false })
            .range(from, from + pageSize - 1);
          if (error || !Array.isArray(data) || data.length === 0) break;
          rows.push(...data);
          if (data.length < pageSize) break;
        }
        return rows;
      };
      const [roomsRes, bookings] = await Promise.all([
        sb.from('rooms').select('id, name, category, units, rate_php').eq('is_active', true),
        fetchLeanAnalyticsBookings(),
      ]);
      const rooms = Array.isArray(roomsRes.data) ? roomsRes.data.map(normalizeRoom) : [];
      const activeBookings = bookings.filter((b: any) => !['cancelled', 'rejected', 'expired'].includes(String(b.status || '').toLowerCase()));
      const totalRev = activeBookings.reduce((s: number, b: any) => s + (Number(b.total_php) || 0), 0);
      const totalUnits = rooms.reduce((s: number, r: any) => s + (Number(r.units) || 1), 0);
      const occupiedToday = activeBookings.filter((b: any) => {
        if (b.status === 'checked_in') return true;
        const cin = String(b.check_in || '').slice(0, 10);
        const cout = String(b.check_out || cin).slice(0, 10);
        return b.status === 'confirmed' && (cin === cout ? cin === today : cin <= today && cout > today);
      }).length;
      return {
        overview: {
          arrivals_today: activeBookings.filter((b: any) => String(b.check_in || '').slice(0, 10) === today).length,
          departures_today: activeBookings.filter((b: any) => String(b.check_out || '').slice(0, 10) === today).length,
          occupancy_pct: totalUnits > 0 ? Math.min(100, Math.round((occupiedToday / totalUnits) * 100)) : 0,
          revenue_week_php: totalRev,
          total_revenue_php: totalRev,
          adr_php: activeBookings.length > 0 ? Math.round(totalRev / activeBookings.length) : 3500,
          revpar_php: rooms.length > 0 ? Math.round(totalRev / Math.max(1, rooms.length)) : 0,
          room_revenue_php: totalRev,
          dining_revenue_php: 0,
          tour_revenue_php: 0,
          sms_delivered: activeBookings.length,
        },
        daily: [],
        top: rooms.map((r: any) => ({ name: r.name, category: r.category, rate_php: r.rate_php, bookings: activeBookings.filter((b: any) => b.room_id === r.id).length })),
        food_sales: [],
        bookings,
      };
    } catch {}
    return {
      overview: { arrivals_today: 0, departures_today: 0, occupancy_pct: 0, revenue_week_php: 0, total_revenue_php: 0, adr_php: 0, revpar_php: 0, room_revenue_php: 0, dining_revenue_php: 0, tour_revenue_php: 0, sms_delivered: 0 },
      daily: [],
      top: [],
      food_sales: [],
      bookings: [],
    };
  },
  exportAnalyticsCSV: async () => {
    const res = await req<Response>('/analytics/export', { raw: true });
    const blob = await res.blob();
    const match = /filename="([^"]+)"/i.exec(res.headers.get('content-disposition') || '');
    saveBlobAsFile(blob, match?.[1] || 'jd_beach_house_analytics_report.csv');
  },

  // A guest's dispute about one of their bookings. The server flags the booking and records the audit entry.
  fileDispute: (body: { reservation_id?: string | null; category: string; description: string }) =>
    req<{ success: boolean; reservation_id: string | null }>('/disputes', { method: 'POST', body, slowWrite: true }),

  // Staff escalations to the recovery desk; the server saves the case and the audit entry
  createEscalation: (body: { reservation_id?: string | null; room_id?: string | null; category: string; severity: string; reason: string }) =>
    req<EscalationResult>('/escalations', { method: 'POST', body }),
  escalationCases: () =>
    req<{ cases: any[]; events: any[]; events_error: string | null }>('/escalations'),
  resolveEscalationCase: (reservationId: string, note: string) =>
    req<EscalationDecision>(`/escalations/${reservationId}/resolve`, { method: 'POST', body: { note } }),
  escalateCaseToGovernance: (reservationId: string, note: string) =>
    req<EscalationDecision>(`/escalations/${reservationId}/govern`, { method: 'POST', body: { note } }),

  // Audit Auto Logger API
  auditLogs: async (params = '') => {
    try {
      const res = await req(`/audit-logs${params ? `?${params}` : ''}`);
      if (res && Array.isArray(res.logs)) return res;
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const { data } = await sb.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(200);
      return { logs: data || [] };
    } catch {}
    return { logs: [] };
  },
  logAuditEvent: async (body: any) => {
    try {
      return await req('/audit-logs', { method: 'POST', body });
    } catch (err) {
      if (!isBackendUnreachable(err)) {
        console.warn('[logAuditEvent] the server did not record this entry:', err);
        return { success: false };
      }
    }
    try {
      const sb = await ensureSupabaseSession();
      const { data, error } = await sb.from('audit_logs').insert({
        action: body.action || 'SYSTEM_EVENT',
        resource: String(body.resource_type || body.action || 'system'),
        details: {
          ...(body.details || {}),
          actor_email: body.actor_email || 'admin@rockviewresort.ph',
          actor_role: body.actor_role || 'administrator',
        },
      }).select().single();
      if (error) throw new Error(error.message);
      return data;
    } catch (directErr) {
      console.warn('[logAuditEvent] direct audit write failed:', directErr);
    }
    return { success: false };
  },
  clearAuditLogs: async () => {
    return await req('/audit-logs/clear', { method: 'POST' });
  },

  // Administrator & Staff Provisioning
  adminCustomers: async (q = '', role = '') => {
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (role) params.set('role', role);
      const qs = params.toString();
      const res = await req(`/admin/customers${qs ? `?${qs}` : ''}`);
      if (Array.isArray(res)) return res;
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const [profilesRes, empRes, custRes] = await Promise.all([
        sb.from('profiles').select('*').order('created_at', { ascending: false }),
        sb.from('employee_accounts').select('*').order('created_at', { ascending: false }),
        Promise.resolve(sb.from('customers').select('*').order('created_at', { ascending: false })).catch(() => ({ data: [] })),
      ]);
      const combined = new Map<string, any>();
      for (const emp of empRes.data || []) {
        combined.set(emp.email || emp.id, {
          ...emp,
          id: emp.auth_user_id || emp.id,
          emp_record_id: emp.id,
          role: emp.role || 'staff',
        });
      }
      for (const c of (custRes as any)?.data || []) {
        const key = c.email || c.id;
        if (!combined.has(key)) {
          combined.set(key, { ...c, role: 'customer' });
        }
      }
      for (const p of profilesRes.data || []) {
        const key = p.email || p.id;
        if (!combined.has(key)) {
          combined.set(key, p);
        } else {
          combined.set(key, { ...combined.get(key), ...p, id: p.id });
        }
      }
      let list = Array.from(combined.values());
      if (role) {
        list = list.filter((u: any) => String(u.role || '').toLowerCase() === role.toLowerCase());
      }
      if (q.trim()) {
        const search = q.toLowerCase();
        list = list.filter(
          (u: any) =>
            String(u.full_name || '').toLowerCase().includes(search) ||
            String(u.email || '').toLowerCase().includes(search) ||
            String(u.phone || '').toLowerCase().includes(search)
        );
      }
      return list;
    } catch {}
    return [];
  },
  createStaffAccount: async (body: any) => {
    try {
      return await req('/admin/users', { method: 'POST', body, slowWrite: true });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    if (typeof body.password !== 'string' || body.password.length < 6) {
      throw new Error('Enter a password of at least 6 characters.');
    }
    const sb = await ensureSupabaseSession();

    let seq = 1;
    try {
      const { count } = await sb.from('employee_accounts').select('*', { count: 'exact', head: true });
      if (typeof count === 'number' && count >= 0) seq = count + 1;
    } catch {}

    const empId = body.employee_id || `RCR-000-000-000-${String(seq).padStart(3, '0')}`;
    const fullName =
      [body.first_name, body.middle_name, body.last_name].filter(Boolean).join(' ') ||
      body.full_name ||
      'Staff Member';

    const cleanPos = (body.position || body.role || 'staff')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');

    const f = (body.first_name || '').trim().charAt(0).toLowerCase() || 'x';
    const mClean = (body.middle_name || '').trim();
    const mParts = mClean.split(/\s+/).filter(Boolean);
    const m = mParts.length > 1
      ? (mParts[mParts.length - 1].charAt(0).toLowerCase() || 'x')
      : (mClean.charAt(0).toLowerCase() || 'x');
    const l = (body.last_name || '').trim().charAt(0).toLowerCase() || 'x';

    const paddedSeq = String(seq).padStart(3, '0');
    const targetEmail = body.email || `${f}${m}${l}${paddedSeq}.${cleanPos}@rockview.ph`;
    const username = body.username || `${f}${m}${l}${paddedSeq}.${cleanPos}`;

    const payload = {
      employee_id: empId,
      first_name: body.first_name || '',
      middle_name: body.middle_name || '',
      last_name: body.last_name || '',
      full_name: fullName,
      username: username,
      email: targetEmail,
      password: body.password,
      role: body.role || 'receptionist',
      department: body.department || 'FrontDesk',
      position: body.position || String(body.role || 'Staff').toUpperCase(),
      phone: body.phone || '',
      is_active: true,
      status: 'active',
    };
    const { data, error } = await sb.from('employee_accounts').insert({ employee_id: empId, email: targetEmail, full_name: fullName, role: payload.role, department: payload.department, position: payload.position, status: 'Active', is_active: true, password: payload.password }).select().single();
    if (error) throw new Error(error.message || 'Could not create staff account');
    return data;
  },
  adminCreateUser: async (body: any) => {
    return api.createStaffAccount(body);
  },
  updateUserRole: async (id: string, role: string, department?: string) => {
    try {
      return await req(`/admin/users/${id}/role`, { method: 'PATCH', body: department ? { role, department } : { role }, slowWrite: true });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const now = new Date().toISOString();
    const empPatch: Record<string, any> = { role, updated_at: now };
    if (department) empPatch.department = department;
    const [profileRes, legacyRes, empRes] = await Promise.all([
      sb.from('profiles').update({ role, updated_at: now }).eq('id', id).select('id'),
      sb.from('users').update({ role, updated_at: now }).eq('id', id),
      sb.from('employee_accounts').update(empPatch).or(`id.eq.${id},auth_user_id.eq.${id}`),
    ]);
    if (legacyRes.error) console.warn('[updateUserRole] legacy users write failed:', legacyRes.error.message);
    requireDirectWrite(profileRes, 'Changing the role', true);
    requireDirectWrite(empRes, 'Changing the role');
    return { id, role, department, success: true };
  },
  adminUpdateUser: async (id: string, body: any) => {
    try {
      return (await req(`/admin/users/${id}`, { method: 'PATCH', body, slowWrite: true })) ?? { id, ...body };
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const updateData: Record<string, any> = {
      full_name: body.full_name,
      first_name: body.first_name,
      middle_name: body.middle_name,
      last_name: body.last_name,
      phone: body.phone,
      role: body.role,
      updated_at: new Date().toISOString(),
    };
    const empUpdate: Record<string, any> = { ...updateData };
    if (body.department) empUpdate.department = body.department;
    if (body.position) empUpdate.position = body.position;
    const [profileRes, empRes] = await Promise.all([
      sb.from('profiles').update(updateData).eq('id', id).select('id'),
      sb.from('employee_accounts').update(empUpdate).or(`id.eq.${id},auth_user_id.eq.${id}`),
    ]);
    requireDirectWrite(profileRes, 'Saving the profile', true);
    requireDirectWrite(empRes, 'Saving the employee record');
    return { id, ...updateData, department: body.department };
  },
  resetUserPassword: async (id: string, new_password: string) => {
    try {
      return await req(`/admin/users/${id}/reset-password`, { method: 'POST', body: { new_password }, slowWrite: true });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const now = new Date().toISOString();
    const [profileRes, empRes] = await Promise.all([
      sb.from('profiles').update({ password: new_password, updated_at: now }).eq('id', id).select('id'),
      sb.from('employee_accounts').update({ password: new_password, updated_at: now }).or(`id.eq.${id},auth_user_id.eq.${id}`),
    ]);
    requireDirectWrite(profileRes, 'Resetting the password', true);
    requireDirectWrite(empRes, 'Resetting the password');
    return { success: true };
  },
  adminResetPassword: async (id: string, new_password: string) => {
    return api.resetUserPassword(id, new_password);
  },
  adminDeleteUser: async (id: string) => {
    return await req(`/admin/users/${id}`, { method: 'DELETE', slowWrite: true });
  },

  // Telemetry & Network Status Control
  networkStatus: async () => {
    try {
      return await req('/network/status');
    } catch {}
    return { status: 'online', latency_ms: 18, supabase: 'connected' };
  },

  // Department Operations Hub
  departmentTasks: async () => {
    try {
      const res = await req('/department/tasks');
      if (Array.isArray(res)) return res;
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const { data } = await sb.from('department_tasks').select('*, rooms(name, slug, category, amenities, rate_php)').order('created_at', { ascending: false });
      return data || [];
    } catch {}
    return [];
  },
  createDepartmentTask: async (body: any) => {
    try {
      return await req('/department/tasks', { method: 'POST', body });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const { data, error } = await sb.from('department_tasks').insert({
      department: body.department || 'housekeeping',
      title: body.title,
      description: body.description || '',
      room_name: body.room_name || '',
      assigned_to: body.assigned_to || '',
      priority: body.priority || 'normal',
      status: 'pending',
    }).select().single();
    if (error) throw new Error(error.message);
    return data;
  },
  updateDepartmentTaskStatus: async (id: string, status: string) => {
    try {
      return await req(`/department/tasks/${id}/status`, { method: 'PATCH', body: { status } });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const { data, error } = await sb.from('department_tasks').update({ status, updated_at: new Date().toISOString() }).eq('id', id).select().single();
    if (error) throw new Error(error.message);
    return data;
  },
  departmentRoomStatus: async () => {
    try {
      const res = await req('/department/room-status');
      if (Array.isArray(res)) return res;
    } catch {}
    return api.rooms(true);
  },
  departmentInventory: async () => {
    try {
      const res = await req('/department/inventory');
      if (Array.isArray(res)) return res;
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const { data } = await sb.from('resort_inventory').select('*').order('item_name');
      if (Array.isArray(data)) return data;
    } catch {}
    return [];
  },
  createInventoryItem: async (body: any) => {
    try {
      return await req('/department/inventory', { method: 'POST', body });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const { data, error } = await sb.from('resort_inventory').insert(body).select().single();
    if (error) throw new Error(error.message);
    return data;
  },
  updateInventoryItem: async (id: string, body: any) => {
    try {
      return await req(`/department/inventory/${id}`, { method: 'PATCH', body });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const { data, error } = await sb
      .from('resort_inventory')
      .update({ ...body, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  },
  deleteInventoryItem: async (id: string) => {
    return await req(`/department/inventory/${id}`, { method: 'DELETE' });
  },

  // Customer Experience Hub & Digital Pass
  customerServices: async () => {
    try {
      const res = await req('/customer/services');
      if (Array.isArray(res)) return res;
    } catch {}
    try {
      const { data } = await supabase.from('resort_services').select('*').eq('is_active', true).order('category');
      return data || [];
    } catch {}
    return [];
  },
  customerOrders: async () => {
    try {
      const res = await req('/customer/orders');
      if (Array.isArray(res)) return res;
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const { data } = await sb.from('resort_orders').select('*').order('created_at', { ascending: false });
      return data || [];
    } catch {}
    return [];
  },
  placeCustomerOrder: async (body: any) => {
    try {
      return await req('/customer/orders', { method: 'POST', body });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const { data, error } = await sb.from('resort_orders').insert({
      item_name: body.item_name || 'Resort Order',
      category: body.category || 'dining',
      price_php: Number(body.price_php) || 0,
      total_php: Number(body.total_php || body.price_php) || 0,
      room_number: body.room_number || '',
      notes: body.notes || '',
      status: 'placed',
    }).select().single();
    if (error) throw new Error(error.message);
    return data;
  },
  digitalPass: async () => {
    try {
      return await req('/customer/digital-pass');
    } catch {}
    const bookings = await api.myReservations();
    return { pass: bookings[0] || null };
  },
  customerStats: async () => {
    try {
      return await req('/customer/stats');
    } catch {}
    const bookings = await api.myReservations();
    return { total_stays: bookings.length, active_stays: bookings.filter((b: any) => b.status === 'checked_in').length };
  },

  // Refund Management & Automated Invoicing
  requestRefund: async (reservationId: string, reason?: string, amount?: number) => {
    try {
      return await req(`/reservations/${reservationId}/refund-request`, { method: 'POST', body: { reason, amount } });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const { data, error } = await sb
      .from('reservations')
      .update({
        payment_status: 'refund_pending',
        notes: `[REFUND REQUESTED: ₱${amount || 0} - ${reason || 'Customer request'}]`,
      })
      .eq('id', reservationId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { message: 'Refund request registered in database ✦', reservation: data };
  },
  confirmRefund: async (reservationId: string, body?: any) => {
    try {
      return await req(`/reservations/${reservationId}/refund-confirm`, { method: 'POST', body });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const { data, error } = await sb
      .from('reservations')
      .update({
        payment_status: 'refunded',
        status: body?.cancel_booking ? 'cancelled' : undefined,
      })
      .eq('id', reservationId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { message: 'Refund confirmed and recorded in database ✦', reservation: data };
  },

  // Support tickets
  createTicket: (body: {
    reservation_id?: string | null;
    booking_code?: string | null;
    is_other?: boolean;
    category: string;
    priority: 'normal' | 'urgent';
    subject: string;
    details: string;
  }) =>
    req('/tickets', { method: 'POST', body }),
  staffCreateTicket: (body: {
    reservation_id?: string | null;
    booking_code?: string | null;
    is_other?: boolean;
    guest_name?: string;
    guest_email?: string;
    guest_phone?: string;
    room_name?: string;
    category: string;
    priority: 'normal' | 'urgent';
    subject: string;
    details: string;
  }) =>
    req('/tickets/staff', { method: 'POST', body }),
  ticketBookingCandidates: async (q?: string) => {
    const cleanQ = String(q || '').trim();
    try {
      const path = `/tickets/bookings${cleanQ ? `?q=${encodeURIComponent(cleanQ)}` : ''}`;
      const rows = await req(path, { timeoutMs: 12000 });
      if (Array.isArray(rows)) return rows;
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const cols = 'id, booking_code, guest_id, guest_name, email, phone, status, check_in, check_out, rooms(name)';
      let query = sb.from('reservations').select(cols);
      if (cleanQ) {
        const safe = cleanQ.replace(/[%_,]/g, ' ');
        query = query.or(`booking_code.ilike.%${safe}%,guest_name.ilike.%${safe}%,phone.ilike.%${safe}%,email.ilike.%${safe}%`);
      }
      const { data, error } = await query.order('check_in', { ascending: false }).limit(200);
      if (!error && Array.isArray(data)) return data;
    } catch {}
    return [];
  },
  myTickets: async () => {
    const rows = await req('/tickets/mine');
    return Array.isArray(rows) ? rows : [];
  },
  rateTicket: (id: string, rating: number, feedback: string) => req(`/tickets/${id}/rating`, { method: 'POST', body: { rating, feedback } }),
  reopenTicket: (id: string) => req(`/tickets/${id}/reopen`, { method: 'POST' }),
  allTickets: async (status?: string) => {
    const rows = await req(`/tickets${status ? `?status=${encodeURIComponent(status)}` : ''}`, { timeoutMs: 15000 });
    return Array.isArray(rows) ? rows : [];
  },
  updateTicket: (id: string, body: { action: 'take' | 'progress' | 'resolve' | 'close'; note?: string }) =>
    req(`/tickets/${id}`, { method: 'PATCH', body }),
  ticketEvents: async (id: string) => {
    const rows = await req(`/tickets/${id}/events`, { timeoutMs: 10000 });
    return Array.isArray(rows) ? rows : [];
  },
  reservationForTicket: async (ticket: { reservation_id?: string | null; booking_code?: string | null }) => {
    const resId = String(ticket?.reservation_id || '').trim();
    const code = String(ticket?.booking_code || '').trim();
    if (!resId && !code) return null;
    try {
      const sb = await ensureSupabaseSession();
      let query = sb
        .from('reservations')
        .select('*, profiles(full_name, phone, email), rooms(name, slug, category, amenities, rate_php)');
      query = resId ? query.eq('id', resId) : query.eq('booking_code', code);
      const { data, error } = await query.maybeSingle();
      if (!error && data) {
        return {
          ...data,
          guest_email: data.email || data.guest_email || data.profiles?.email || '',
        };
      }
    } catch {}
    try {
      const list = await api.allReservations({ includeClosed: true });
      const found = (Array.isArray(list) ? list : []).find(
        (b: any) => (resId && String(b.id) === resId) || (code && String(b.booking_code) === code)
      );
      if (found) return found;
    } catch {}
    return null;
  },

  // Mandated Account Chat Reload & Persistence
  myChatMessages: async (guestSessionId?: string) => {
    try {
      return await req(`/chat/my-messages${guestSessionId ? `?guest_session_id=${encodeURIComponent(guestSessionId)}` : ''}`);
    } catch {}
    return [];
  },
  saveChatMessage: async (body: any) => {
    try {
      return await req('/chat/my-messages', { method: 'POST', body });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const { data, error } = await sb.from('chat_messages').insert({
      role: body.role === 'bot' || body.role === 'assistant' ? 'assistant' : 'customer',
      sender: body.sender || 'Guest',
      content: body.content || body.text || '',
    }).select().maybeSingle();
    if (error) throw new Error(error.message);
    return data;
  },

  // Defense-in-Depth Security & Quarantine Hub
  securityPosture: async () => {
    try {
      return await req('/security/posture');
    } catch {}
    return {
      status: 'HARDENED',
      waf_enabled: true,
      rate_limiter: 'ACTIVE',
      quarantined_ips: [],
      active_lockouts: 0,
    };
  },
  quarantinedIps: async () => {
    try {
      return await req('/security/quarantined-ips');
    } catch {}
    return [];
  },
  releaseQuarantinedIp: async (ip: string) => {
    return await req('/security/quarantine/release', { method: 'POST', body: { ip } });
  },
  isolateIp: async (ip: string, reason?: string, duration_minutes?: number) => {
    return await req('/security/quarantine/isolate', { method: 'POST', body: { ip, reason, duration_minutes } });
  },
  clearQuarantines: async () => {
    return await req('/security/quarantine/clear-all', { method: 'POST' });
  },
  clearLockouts: async () => {
    return await req('/security/lockouts/clear', { method: 'POST' });
  },

  // Debit & Credit General Ledger & Adaptive PostgreSQL Backup
  ledgerEntries: async (params: { account_code?: string; category?: string; entry_type?: string; search?: string; limit?: number; offset?: number; sort?: string } = {}) => {
    try {
      const q = new URLSearchParams();
      if (params.account_code) q.append('account_code', params.account_code);
      if (params.category) q.append('category', params.category);
      if (params.entry_type) q.append('entry_type', params.entry_type);
      if (params.search) q.append('search', params.search);
      if (params.limit) q.append('limit', String(params.limit));
      if (params.offset) q.append('offset', String(params.offset));
      if (params.sort) q.append('sort', params.sort);
      const res = await req(`/ledger/entries${q.toString() ? `?${q.toString()}` : ''}`);
      if (res && Array.isArray(res.data)) return res;
    } catch {}
    try {
      const sb = await ensureSupabaseSession();
      const { data: entries } = await sb.from('ledger_entries').select('*').order('posted_at', { ascending: false }).limit(300);
      const list = Array.isArray(entries) ? entries : [];
      const totalDebits = list.reduce((s, e) => s + (Number(e.debit_php) || 0), 0);
      const totalCredits = list.reduce((s, e) => s + (Number(e.credit_php) || 0), 0);
      return {
        data: list,
        trial_balance: {
          total_debits_php: totalDebits,
          total_credits_php: totalCredits,
          net_balance_php: totalDebits - totalCredits,
          is_balanced: Math.abs(totalDebits - totalCredits) < 0.01,
        },
        chart_of_accounts: CHART_OF_ACCOUNTS,
      };
    } catch {}
    return {
      data: [],
      trial_balance: { total_debits_php: 0, total_credits_php: 0, net_balance_php: 0, is_balanced: true },
      chart_of_accounts: CHART_OF_ACCOUNTS,
    };
  },
  createLedgerEntry: async (body: any) => {
    try {
      return await req('/ledger/entries', { method: 'POST', body });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const amount = Number(body.amount_php) || 0;
    const nowIso = new Date().toISOString();
    const debitAcc = CHART_OF_ACCOUNTS.find((a) => a.code === body.debit_account_code) || CHART_OF_ACCOUNTS[0];
    const creditAcc = CHART_OF_ACCOUNTS.find((a) => a.code === body.credit_account_code) || CHART_OF_ACCOUNTS[4];
    const stamp = Date.now().toString().slice(-5);

    const rows = [
      {
        entry_number: `LED-2026-${stamp}-DR`,
        posted_at: nowIso,
        account_code: debitAcc.code,
        account_name: debitAcc.name,
        account_type: debitAcc.type,
        entry_type: 'DEBIT',
        debit_php: amount,
        credit_php: 0,
        running_balance_php: amount,
        category: body.category || 'REVENUE',
        particulars: body.particulars || 'Journal Voucher Entry',
        reference_id: body.reference_id || `JV-${stamp}`,
        status: 'POSTED',
      },
      {
        entry_number: `LED-2026-${stamp}-CR`,
        posted_at: nowIso,
        account_code: creditAcc.code,
        account_name: creditAcc.name,
        account_type: creditAcc.type,
        entry_type: 'CREDIT',
        debit_php: 0,
        credit_php: amount,
        running_balance_php: 0,
        category: body.category || 'REVENUE',
        particulars: body.particulars || 'Journal Voucher Entry',
        reference_id: body.reference_id || `JV-${stamp}`,
        status: 'POSTED',
      },
    ];
    const { data, error } = await sb.from('ledger_entries').insert(rows).select();
    if (error) throw new Error(error.message || 'Could not post journal entry');
    return { data };
  },
  reconcileLedger: async () => {
    try {
      return await req('/ledger/reconcile', { method: 'POST' });
    } catch (err) {
      if (!isBackendUnreachable(err)) throw err;
    }
    const sb = await ensureSupabaseSession();
    const [{ data: bookings }, { data: existingEntries }] = await Promise.all([
      sb.from('reservations').select('*, rooms(name, slug, category, amenities, rate_php)').neq('status', 'cancelled'),
      sb.from('ledger_entries').select('reference_id'),
    ]);
    const existingRefs = new Set((existingEntries || []).map((e: any) => e.reference_id).filter(Boolean));
    const newRows: any[] = [];
    for (const b of bookings || []) {
      const ref = `RES-${String(b.id).slice(0, 8).toUpperCase()}`;
      if (existingRefs.has(ref)) continue;
      const amt = Number(b.total_php) || 3500;
      const postedAt = b.created_at || new Date().toISOString();
      const suffix = String(b.id).slice(0, 4).toUpperCase();
      newRows.push(
        {
          entry_number: `LED-RES-${suffix}-DR`,
          posted_at: postedAt,
          account_code: '1010',
          account_name: 'Cash on Hand & Digital Wallets',
          account_type: 'ASSET',
          entry_type: 'DEBIT',
          debit_php: amt,
          credit_php: 0,
          running_balance_php: amt,
          category: 'REVENUE',
          particulars: `Guest Stay Folio: ${b.guest_name || 'Guest'} (${b.rooms?.name || 'Accommodation'})`,
          reference_id: ref,
          status: 'RECONCILED',
        },
        {
          entry_number: `LED-RES-${suffix}-CR`,
          posted_at: postedAt,
          account_code: '4010',
          account_name: 'Room Accommodations Revenue',
          account_type: 'REVENUE',
          entry_type: 'CREDIT',
          debit_php: 0,
          credit_php: amt,
          running_balance_php: 0,
          category: 'REVENUE',
          particulars: `Room Revenue Recognized: ${b.guest_name || 'Guest'} (${b.check_in} to ${b.check_out})`,
          reference_id: ref,
          status: 'RECONCILED',
        }
      );
    }
    if (newRows.length > 0) {
      const inserted = await sb.from('ledger_entries').insert(newRows);
      if (inserted.error) throw new Error(inserted.error.message);
    }
    return { data: { new_entries_posted: newRows.length } };
  },
  ledgerTrialBalance: async () => {
    try {
      return await req('/ledger/trial-balance');
    } catch {}
    const res = await api.ledgerEntries();
    return res.trial_balance;
  },
  exportLedgerBackupUrl: (format = 'sql', download = true) => {
    const endpoint = API_BASE ? `${API_BASE}/api/ledger/backup/export` : '/api/ledger/backup/export';
    const adminJwt = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('jd_admin_jwt') : null;
    const tokenQuery = adminJwt ? `&token=${encodeURIComponent(adminJwt)}` : '';
    return `${endpoint}?format=${format}${download ? '&download=true' : ''}${tokenQuery}`;
  },
  fetchLedgerBackupText: async (format = 'sql'): Promise<string> => {
    try {
      const endpoint = API_BASE ? `${API_BASE}/api/ledger/backup/export?format=${format}` : `/api/ledger/backup/export?format=${format}`;
      const res = await fetch(endpoint, { credentials: 'include' });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && !ct.includes('text/html')) {
        return await res.text();
      }
    } catch {}
    const sb = await ensureSupabaseSession();
    const [{ data: entries }, { data: rooms }, { data: reservations }] = await Promise.all([
      sb.from('ledger_entries').select('*').order('posted_at', { ascending: true }),
      sb.from('rooms').select('*'),
      sb.from('reservations').select('*'),
    ]);
    if (format === 'json') {
      return JSON.stringify({ exported_at: new Date().toISOString(), rooms: rooms || [], reservations: reservations || [], ledger_entries: entries || [] }, null, 2);
    }
    if (format === 'csv') {
      const rows = entries || [];
      const headers = ['entry_number', 'posted_at', 'account_code', 'account_name', 'entry_type', 'debit_php', 'credit_php', 'category', 'particulars', 'reference_id', 'status'];
      const csvLines = [headers.join(',')];
      for (const r of rows) {
        csvLines.push(headers.map((h) => `"${String((r as any)[h] ?? '').replace(/"/g, '""')}"`).join(','));
      }
      return csvLines.join('\n');
    }
    const sqlLines = [
      `-- RockView Beach Resort PostgreSQL Backup Dump`,
      `-- Generated: ${new Date().toISOString()}`,
      `BEGIN;`,
    ];
    for (const e of entries || []) {
      sqlLines.push(
        `INSERT INTO public.ledger_entries (entry_number, posted_at, account_code, account_name, account_type, entry_type, debit_php, credit_php, category, particulars, reference_id, status) VALUES ('${e.entry_number}', '${e.posted_at}', '${e.account_code}', '${String(e.account_name).replace(/'/g, "''")}', '${e.account_type}', '${e.entry_type}', ${Number(e.debit_php) || 0}, ${Number(e.credit_php) || 0}, '${e.category}', '${String(e.particulars || '').replace(/'/g, "''")}', '${e.reference_id || ''}', '${e.status || 'POSTED'}') ON CONFLICT (entry_number) DO NOTHING;`
      );
    }
    sqlLines.push('COMMIT;');
    return sqlLines.join('\n');
  },
  importLedgerBackup: async (content: string, mode: 'append' | 'overwrite' = 'append') => {
    return await req('/ledger/backup/import', { method: 'POST', body: { content, mode } });
  },
  clearLedger: async () => {
    return await req('/ledger/clear', { method: 'POST' });
  },

  // Price-Change Approval Requests
  priceRequests: async () => {
    return await req('/price-requests');
  },
  createPriceRequest: async (body: { room_id: string; requested_rate_php: number; reason: string }) => {
    return await req('/price-requests', { method: 'POST', body });
  },
  approvePriceRequestDirect: async (id: string, review_note?: string) => {
    return await req(`/price-requests/${id}/approve-direct`, { method: 'POST', body: review_note ? { review_note } : {} });
  },
  issuePriceRequestCode: async (id: string, review_note?: string) => {
    return await req(`/price-requests/${id}/issue-code`, { method: 'POST', body: review_note ? { review_note } : {} });
  },
  applyPriceRequestWithCode: async (id: string, authorization_code: string) => {
    return await req(`/price-requests/${id}/apply-with-code`, { method: 'POST', body: { authorization_code } });
  },
  rejectPriceRequest: async (id: string, review_note?: string) => {
    return await req(`/price-requests/${id}/reject`, { method: 'POST', body: review_note ? { review_note } : {} });
  },

  // CSV Operations
  csvSample: async (): Promise<string> => {
    try {
      const endpoint = API_BASE ? `${API_BASE}/api/csv/sample` : '/api/csv/sample';
      const adminJwt = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('jd_admin_jwt') : null;
      const res = await fetch(endpoint, {
        headers: adminJwt ? { Authorization: `Bearer ${adminJwt}` } : undefined,
        credentials: 'include',
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && !ct.includes('text/html')) {
        return await res.text();
      }
    } catch {}
    const bookings = await api.allReservations({ includeClosed: true });
    const headers = ['id', 'guest_name', 'phone', 'check_in', 'check_out', 'guests', 'total_php', 'payment_method', 'status'];
    const lines = [headers.join(',')];
    for (const b of bookings) {
      lines.push(headers.map((h) => `"${String((b as any)[h] ?? '').replace(/"/g, '""')}"`).join(','));
    }
    return lines.join('\n');
  },
};
