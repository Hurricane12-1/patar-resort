import {
  getOfferingLabel,
  getRateUnitSuffix,
  inferOfferingType,
  sanitizeSpecsForType,
  type OfferingSpecs,
} from './offeringSpecs.ts';

export interface RoomInfoSource {
  id?: string | number;
  name?: string | null;
  category?: string | null;
  description?: string | null;
  offering_type?: string | null;
  rate_php?: number | string | null;
  capacity?: number | string | null;
  units?: number | string | null;
  images?: unknown;
  image_url?: string | null;
  amenities?: unknown;
  specs?: unknown;
}

export interface RoomBookingSummary {
  status: string;
  stay: string;
}

export interface RoomInfoState {
  isActive: boolean;
  booking: RoomBookingSummary | null;
}

export interface RoomInfoRow {
  label: string;
  value: string;
}

export interface RoomInfoView {
  name: string;
  typeLabel: string;
  images: string[];
  description: string | null;
  details: RoomInfoRow[];
  features: RoomInfoRow[];
  amenities: string[];
}

const SPEC_LABELS = new Map<string, string>([
  ['bed_config', 'Beds'],
  ['bathroom_type', 'Bathroom'],
  ['view_type', 'View'],
  ['check_in_out', 'Check-in and check-out'],
  ['cottage_style', 'Style'],
  ['usage_mode', 'Usage'],
  ['beachfront_proximity', 'Shoreline'],
  ['seating_tables', 'Seating'],
  ['grilling_area', 'Grilling area'],
  ['power_outlet', 'Power outlet'],
  ['duration', 'Duration'],
  ['offer_subtype', 'Tour type'],
  ['destinations', 'Destinations'],
  ['inclusions', 'Inclusions'],
]);

const HIDDEN_SPEC_KEYS = new Set(['pricing_mode']);

export function bookingStatusLabel(status: string): string {
  switch (status) {
    case 'on_hold':
      return 'On hold';
    case 'pending':
      return 'Pending';
    case 'checked_in':
      return 'Checked in';
    default:
      return 'Booked';
  }
}

export function describeCurrentStatus({ isActive, booking }: RoomInfoState): string {
  if (!isActive) return 'Maintenance';
  if (booking) return `${bookingStatusLabel(booking.status)}, ${booking.stay}`;
  return 'Available';
}

export function describeSpecs(specs: OfferingSpecs): RoomInfoRow[] {
  return Object.entries(specs)
    .filter(([key, value]) => !HIDDEN_SPEC_KEYS.has(key) && value !== undefined && value !== null && value !== '')
    .map(([key, value]) => ({
      label: SPEC_LABELS.get(key) ?? humanize(key),
      value: typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value),
    }));
}

export function listAmenities(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item !== '' && !item.startsWith('__'));
}

export function listImages(room: Pick<RoomInfoSource, 'images' | 'image_url'>): string[] {
  const gallery = Array.isArray(room.images)
    ? room.images.filter((src): src is string => typeof src === 'string' && src.trim() !== '')
    : [];
  if (gallery.length > 0) return gallery;
  return room.image_url ? [room.image_url] : [];
}

export function buildRoomInfo(room: RoomInfoSource, state: RoomInfoState): RoomInfoView {
  const offeringType = inferOfferingType(room);
  const specs = sanitizeSpecsForType(offeringType, isRecord(room.specs) ? room.specs : {});
  const rate = Number(room.rate_php) || 0;
  const capacity = Number(room.capacity) || 0;
  const units = Number(room.units) || 0;
  const description = typeof room.description === 'string' ? room.description.trim() : '';

  return {
    name: room.name ?? '',
    typeLabel: getOfferingLabel(offeringType),
    images: listImages(room),
    description: description || null,
    details: [
      { label: 'Category', value: room.category?.trim() || 'Not set' },
      { label: 'Rate', value: formatRate(rate, getRateUnitSuffix(offeringType, specs)) },
      { label: 'Capacity', value: capacity > 0 ? `Up to ${capacity} guests` : 'Not set' },
      { label: 'Units', value: String(units) },
      { label: 'Current status', value: describeCurrentStatus(state) },
    ],
    features: describeSpecs(specs),
    amenities: listAmenities(room.amenities),
  };
}

function formatRate(rate: number, suffix: string): string {
  return rate > 0 ? `₱${rate.toLocaleString('en-US')} ${suffix}` : 'Not set';
}

function humanize(key: string): string {
  const text = key.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
