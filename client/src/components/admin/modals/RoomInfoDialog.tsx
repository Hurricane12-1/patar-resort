import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import RoomImageCarousel from '../../RoomImageCarousel';
import { buildRoomInfo, type RoomBookingSummary, type RoomInfoSource } from '../../../lib/roomInfo';

const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export interface RoomInfoDialogProps {
  room: RoomInfoSource;
  isActive: boolean;
  booking: RoomBookingSummary | null;
  isLightMode: boolean;
  onClose: () => void;
}

export function RoomInfoDialog({ room, isActive, booking, isLightMode, onClose }: RoomInfoDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const info = buildRoomInfo(room, { isActive, booking });

  useEffect(() => {
    const returnFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      returnFocusTo?.focus({ preventScroll: true });
    };
  }, []);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = items[0];
    const last = items[items.length - 1];
    if (!first) return;
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const themeClass = isLightMode ? 'is-light' : 'is-dark';
  const statusClass = isActive ? 'is-active' : 'is-maintenance';

  return createPortal(
    <div className="rv-room-info-layer">
      <button type="button" tabIndex={-1} aria-label="Close room details" onClick={onClose} className="rv-room-info-backdrop" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rv-room-info-title"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className={`rv-room-info-dialog ${themeClass}`}
      >
        <header className="rv-room-info-header">
          <div className="rv-room-info-tags">
            <span className="rv-room-info-tag">{info.typeLabel}</span>
            <span className={`rv-room-info-tag ${statusClass}`}>{isActive ? 'Active' : 'Maintenance'}</span>
          </div>
          <button type="button" onClick={onClose} aria-label="Close room details" className="rv-room-info-close">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>

        <div className="rv-room-info-body">
          <RoomImageCarousel images={info.images} roomName={info.name} height={240} autoScroll={false} />

          <h2 id="rv-room-info-title" className="rv-room-info-title">
            {info.name}
          </h2>
          <p className="rv-room-info-description">{info.description ?? 'No description added yet.'}</p>

          <section className="rv-room-info-section" aria-labelledby="rv-room-info-details">
            <h3 id="rv-room-info-details">Details</h3>
            <dl className="rv-room-info-list">
              {info.details.map((row) => (
                <div key={row.label} className="rv-room-info-row">
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {info.features.length > 0 && (
            <section className="rv-room-info-section" aria-labelledby="rv-room-info-features">
              <h3 id="rv-room-info-features">Features</h3>
              <dl className="rv-room-info-list">
                {info.features.map((row) => (
                  <div key={row.label} className="rv-room-info-row">
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          <section className="rv-room-info-section" aria-labelledby="rv-room-info-amenities">
            <h3 id="rv-room-info-amenities">Amenities</h3>
            {info.amenities.length > 0 ? (
              <ul className="rv-room-info-chips">
                {info.amenities.map((amenity, index) => (
                  <li key={`${index}-${amenity}`}>{amenity}</li>
                ))}
              </ul>
            ) : (
              <p className="rv-room-info-description">No amenities listed.</p>
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body
  );
}
