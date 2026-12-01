import type { PaymentState } from './stayPayment.ts';

export type PaymentTone = 'paid' | 'due' | 'neutral' | 'refund';
export type ReservationTone = 'good' | 'wait' | 'bad';

export interface VoucherPaymentInput {
  paymentState: PaymentState;
  status?: string;
  paymentMethod?: string;
  totalAmount: number;
  downpaymentAmount: number;
  balanceAmount: number;
  amountPaid: number;
}

export interface PaymentRow {
  title: string;
  note: string;
  amount: number;
  tone: PaymentTone;
}

export interface VoucherPaymentView {
  reservation: { label: string; tone: ReservationTone };
  downpayment: PaymentRow;
  balance: PaymentRow;
  /** The two payment lines of the copied summary. */
  summary: { downpayment: string; balance: string };
  /** The status and the two payment lines of the downloaded itinerary. */
  itinerary: { status: string; downpayment: string; balance: string };
}

const DESK_NOTE = 'Payable at Front Desk check-in (Cash / Card)';

const peso = (n: number): string => `₱${n.toLocaleString('en-PH')}`;
const php = (n: number): string => `PHP ${n.toLocaleString('en-PH')}`;
const itineraryLine = (label: string, amount: number, tag: string): string => `${label.padEnd(18)}: ${php(amount)} [${tag}]`;

/**
 * Words the voucher uses for what has been paid and what is still due. The split shown
 * (50/50, or 30/70 for a front desk booking) comes from the amounts, so it is never a fixed claim.
 */
export function describeVoucherPayment(v: VoucherPaymentInput): VoucherPaymentView {
  const method = v.paymentMethod || 'Bank Transfer';
  const status = String(v.status || '').toLowerCase();

  const downpaymentPercent = v.totalAmount > 0 ? Math.round((v.downpaymentAmount / v.totalAmount) * 100) : 0;
  const hasSplit = downpaymentPercent > 0 && downpaymentPercent < 100;
  const downpaymentName = hasSplit ? `${downpaymentPercent}% Downpayment` : 'Downpayment';
  const balancePrefix = hasSplit ? `${100 - downpaymentPercent}% ` : '';

  const reservation: VoucherPaymentView['reservation'] =
    status === 'cancelled' ? { label: 'Reservation Cancelled', tone: 'bad' }
      : status === 'pending' ? { label: 'Reservation Pending Confirmation', tone: 'wait' }
        : { label: 'Official Confirmed Reservation', tone: 'good' };

  const statusWord = status === 'cancelled' ? 'CANCELLED' : status === 'pending' ? 'PENDING CONFIRMATION' : 'CONFIRMED';
  const paymentWord: Record<PaymentState, string> = {
    paid: 'PAID IN FULL',
    partially_paid: hasSplit ? `${downpaymentPercent}% DEPOSIT PAID` : 'DEPOSIT PAID',
    unpaid: 'DOWNPAYMENT NOT YET PAID',
    refund_pending: 'REFUND PENDING',
    refunded: 'REFUNDED',
  };
  const itineraryStatus = statusWord === 'CONFIRMED' && v.paymentState === 'partially_paid'
    ? `CONFIRMED & GUARANTEED (${paymentWord.partially_paid})`
    : `${statusWord} (${paymentWord[v.paymentState]})`;

  const dueAtCheckIn = `${balancePrefix}Due at Checkin`;
  const checkInBalance = `${balancePrefix}Check-in Balance`;
  const balanceDue: PaymentRow = {
    title: `${balancePrefix}Balance Due Upon Arrival`,
    note: DESK_NOTE,
    amount: v.balanceAmount,
    tone: 'due',
  };
  const nothingDue = (note: string): PaymentRow => ({ title: 'No Balance Due', note, amount: 0, tone: 'neutral' });

  switch (v.paymentState) {
    case 'paid':
      return {
        reservation,
        downpayment: { title: 'Paid in Full (Verified)', note: `Secured via ${method}`, amount: v.amountPaid, tone: 'paid' },
        balance: { title: 'Nothing Due Upon Arrival', note: 'This stay is fully paid.', amount: 0, tone: 'neutral' },
        summary: { downpayment: `Paid in Full: ${peso(v.amountPaid)} (${method})`, balance: `Check-in Balance: ${peso(0)}` },
        itinerary: {
          status: itineraryStatus,
          downpayment: itineraryLine('Paid in Full', v.amountPaid, `PAID via ${method}`),
          balance: itineraryLine('Due at Checkin', 0, 'NOTHING DUE'),
        },
      };

    case 'unpaid':
      return {
        reservation,
        downpayment: { title: `${downpaymentName} Due`, note: `Not yet paid · ${method}`, amount: v.downpaymentAmount, tone: 'due' },
        balance: { ...balanceDue, tone: 'neutral' },
        summary: {
          downpayment: `${downpaymentName} Due (not yet paid): ${peso(v.downpaymentAmount)} (${method})`,
          balance: `${checkInBalance}: ${peso(v.balanceAmount)}`,
        },
        itinerary: {
          status: itineraryStatus,
          downpayment: itineraryLine(downpaymentName, v.downpaymentAmount, `NOT YET PAID - ${method}`),
          balance: itineraryLine(dueAtCheckIn, v.balanceAmount, 'PAYABLE UPON ARRIVAL'),
        },
      };

    case 'refund_pending':
      return {
        reservation,
        downpayment: { title: 'Refund Pending', note: 'The amount paid is being returned.', amount: v.amountPaid, tone: 'refund' },
        balance: nothingDue('This booking has a refund on record.'),
        summary: { downpayment: `Refund Pending: ${peso(v.amountPaid)}`, balance: `Check-in Balance: ${peso(0)}` },
        itinerary: {
          status: itineraryStatus,
          downpayment: itineraryLine('Refund Pending', v.amountPaid, 'REFUND PENDING'),
          balance: itineraryLine('Due at Checkin', 0, 'NOTHING DUE'),
        },
      };

    case 'refunded':
      return {
        reservation,
        downpayment: { title: 'Refunded', note: 'The amount paid has been returned.', amount: v.amountPaid, tone: 'neutral' },
        balance: nothingDue('This booking has been refunded.'),
        summary: { downpayment: `Refunded: ${peso(v.amountPaid)}`, balance: `Check-in Balance: ${peso(0)}` },
        itinerary: {
          status: itineraryStatus,
          downpayment: itineraryLine('Refunded', v.amountPaid, 'REFUNDED'),
          balance: itineraryLine('Due at Checkin', 0, 'NOTHING DUE'),
        },
      };

    default:
      return {
        reservation,
        downpayment: { title: `${downpaymentName} (Verified)`, note: `Secured via ${method}`, amount: v.downpaymentAmount, tone: 'paid' },
        balance: balanceDue,
        summary: {
          downpayment: `${downpaymentName} Paid: ${peso(v.downpaymentAmount)} (${method})`,
          balance: `${checkInBalance}: ${peso(v.balanceAmount)}`,
        },
        itinerary: {
          status: itineraryStatus,
          downpayment: itineraryLine(downpaymentName, v.downpaymentAmount, `PAID via ${method}`),
          balance: itineraryLine(dueAtCheckIn, v.balanceAmount, 'PAYABLE UPON ARRIVAL'),
        },
      };
  }
}
