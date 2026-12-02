import ReservationActionsMenu from '../ReservationActionsMenu';
import { AdminViewDialog } from './AdminViewDialog';
import { fmtDate, money } from '../../../lib/format';
import type { ReservationActionKey } from '../../../lib/reservationActionsMenu';
import { stayPayment } from '../../../lib/stayPayment';
import {
  ACTIONS_THAT_OPEN_ANOTHER_DIALOG,
  reservationFolioCode,
  reservationGuestName,
  reservationNotes,
  reservationPaymentLabel,
  reservationPaymentTone,
  reservationPhone,
  reservationStatusLabel,
  reservationStatusTone,
} from '../../../lib/reservationView';
import '../../../styles/reservation-view.css';

export interface ReservationViewDialogProps {
  booking: any;
  roomName: string;
  isLightMode: boolean;
  onAction: (action: ReservationActionKey) => void;
  onClose: () => void;
}

export function ReservationViewDialog({ booking, roomName, isLightMode, onAction, onClose }: ReservationViewDialogProps) {
  const guestName = reservationGuestName(booking);
  const phone = reservationPhone(booking);
  const notes = reservationNotes(booking);
  const payment = stayPayment(booking);
  const nights = Number(booking.nights) || 1;
  const guests = Number(booking.guests) || 0;

  const runAction = (action: ReservationActionKey) => {
    if (ACTIONS_THAT_OPEN_ANOTHER_DIALOG.has(action)) onClose();
    onAction(action);
  };

  return (
    <AdminViewDialog
      titleId="rv-reservation-view-title"
      isLightMode={isLightMode}
      onClose={onClose}
      tags={
        <>
          <span className={`rv-admin-view-tag is-${reservationStatusTone(booking.status)}`}>
            {reservationStatusLabel(booking.status)}
          </span>
          <span className={`rv-admin-view-tag is-${reservationPaymentTone(payment.state)}`}>
            {reservationPaymentLabel(payment.state)}
          </span>
        </>
      }
      footer={
        <div className="rv-reservation-actions">
          <button type="button" className="rv-reservation-action" onClick={() => runAction('edit')}>
            Edit reservation
          </button>
          <button type="button" className="rv-reservation-action" onClick={() => runAction('receipt')}>
            Receipt & folio
          </button>
          <button type="button" className="rv-reservation-action" onClick={() => runAction('timeline')}>
            Status timeline
          </button>
          <ReservationActionsMenu
            guestName={guestName}
            status={booking.status}
            paymentStatus={booking.payment_status}
            isLightMode={isLightMode}
            excludedKeys={['view']}
            onSelect={runAction}
          />
        </div>
      }
    >
      <h2 id="rv-reservation-view-title" className="rv-admin-view-title">
        {guestName}
      </h2>
      <p className="rv-admin-view-text">Folio {reservationFolioCode(booking)}</p>

      <section className="rv-admin-view-section" aria-labelledby="rv-reservation-guest">
        <h3 id="rv-reservation-guest">Guest</h3>
        <dl className="rv-admin-view-fields">
          <Field label="Guest name" value={guestName} />
          <Field label="Phone" value={phone || 'Not recorded'} />
        </dl>
      </section>

      <section className="rv-admin-view-section" aria-labelledby="rv-reservation-stay">
        <h3 id="rv-reservation-stay">Stay</h3>
        <dl className="rv-admin-view-fields">
          <Field label="Room" value={roomName || 'No room assigned'} />
          <Field label="Check-in" value={fmtDate(booking.check_in)} />
          <Field label="Check-out" value={fmtDate(booking.check_out)} />
          <Field label="Nights" value={`${nights} ${nights === 1 ? 'night' : 'nights'}`} />
          <Field label="Guests" value={guests > 0 ? `${guests} ${guests === 1 ? 'guest' : 'guests'}` : 'Not recorded'} />
        </dl>
      </section>

      <section className="rv-admin-view-section" aria-labelledby="rv-reservation-payment">
        <h3 id="rv-reservation-payment">Payment</h3>
        <dl className="rv-admin-view-fields">
          <Field label="Payment method" value={booking.payment_method || 'Not recorded'} />
          <Field label="Total" value={money(payment.total)} />
          <Field label="Paid" value={money(payment.paid)} />
          <Field label="Balance" value={money(payment.balance)} />
        </dl>
      </section>

      <section className="rv-admin-view-section" aria-labelledby="rv-reservation-notes">
        <h3 id="rv-reservation-notes">Notes</h3>
        <p className="rv-admin-view-text">{notes || 'No notes'}</p>
      </section>
    </AdminViewDialog>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="rv-admin-view-field">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
