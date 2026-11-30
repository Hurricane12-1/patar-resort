// What a stay costs: the room rate for every night, with Friday and Saturday nights at the weekend rate.
// No cleaning, conservation or tourism tax line is added.
// server/src/lib/guestStayPricing.js applies the same rules to the price the server stores.
// Change both files together, or the price on the page and the stored price drift apart.
export const WEEKEND_RATE_MULTIPLIER = 1.15;

function parseLocalDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

function localISO(dt: Date): string {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function nightsBetween(checkIn?: string | null, checkOut?: string | null): number {
  if (!checkIn || !checkOut) return 0;
  const diff = parseLocalDate(checkOut).getTime() - parseLocalDate(checkIn).getTime();
  return Math.max(0, Math.round(diff / 86400000));
}

/** Friday and Saturday nights are charged the weekend rate. */
export function isWeekendNight(iso: string): boolean {
  const dow = parseLocalDate(iso).getDay();
  return dow === 5 || dow === 6;
}

export interface StayPrice {
  baseRate: number;
  nights: number;
  nightsTotal: number;
  grandTotal: number;
}

export function computeStayPrice(baseRate: number, checkIn?: string | null, checkOut?: string | null): StayPrice {
  const nights = nightsBetween(checkIn, checkOut);
  if (!checkIn || !checkOut || nights <= 0) {
    return { baseRate, nights: 0, nightsTotal: 0, grandTotal: 0 };
  }
  let nightsTotal = 0;
  const cursor = parseLocalDate(checkIn);
  for (let i = 0; i < nights; i++) {
    nightsTotal += isWeekendNight(localISO(cursor)) ? Math.round(baseRate * WEEKEND_RATE_MULTIPLIER) : baseRate;
    cursor.setDate(cursor.getDate() + 1);
  }
  return { baseRate, nights, nightsTotal, grandTotal: nightsTotal };
}
