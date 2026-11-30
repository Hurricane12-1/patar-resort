export type PaymentState = 'paid' | 'partially_paid' | 'unpaid' | 'refund_pending' | 'refunded';

export interface StayPayment {
  state: PaymentState;
  total: number;
  paid: number;
  balance: number;
}

interface PaymentFields {
  payment_status?: unknown;
  total_php?: unknown;
  total_price?: unknown;
  total_amount?: unknown;
  downpayment_php?: unknown;
}

const STATES: readonly string[] = ['paid', 'partially_paid', 'unpaid', 'refund_pending', 'refunded'];

const toAmount = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const toCents = (n: number): number => Math.round(n * 100) / 100;

/**
 * A reservation saves a payment status and the downpayment, not the amount paid,
 * so the amount paid is worked out from those two. A booking with no total shows 0
 * instead of a made-up amount.
 */
export function stayPayment(booking: PaymentFields | null | undefined): StayPayment {
  const key = String(booking?.payment_status ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const state = (STATES.includes(key) ? key : 'unpaid') as PaymentState;

  const total = toAmount(booking?.total_php) || toAmount(booking?.total_price) || toAmount(booking?.total_amount);
  const downpayment = Math.min(total, toAmount(booking?.downpayment_php));

  if (state === 'paid') return { state, total, paid: total, balance: 0 };
  if (state === 'partially_paid') return { state, total, paid: downpayment, balance: toCents(total - downpayment) };
  if (state === 'unpaid') return { state, total, paid: 0, balance: total };

  // The refund request defaults to the downpayment, or to the whole total when there is none.
  return { state, total, paid: downpayment > 0 ? downpayment : total, balance: 0 };
}
