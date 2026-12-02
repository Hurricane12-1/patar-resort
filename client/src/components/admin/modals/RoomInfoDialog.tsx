import RoomImageCarousel from '../../RoomImageCarousel';
import { buildRoomInfo, type RoomBookingSummary, type RoomInfoSource } from '../../../lib/roomInfo';
import { AdminViewDialog } from './AdminViewDialog';

export interface RoomInfoDialogProps {
  room: RoomInfoSource;
  isActive: boolean;
  booking: RoomBookingSummary | null;
  isLightMode: boolean;
  onClose: () => void;
}

export function RoomInfoDialog({ room, isActive, booking, isLightMode, onClose }: RoomInfoDialogProps) {
  const info = buildRoomInfo(room, { isActive, booking });

  return (
    <AdminViewDialog
      titleId="rv-room-info-title"
      isLightMode={isLightMode}
      onClose={onClose}
      tags={
        <>
          <span className="rv-admin-view-tag is-info">{info.typeLabel}</span>
          <span className={`rv-admin-view-tag ${isActive ? 'is-positive' : 'is-negative'}`}>
            {isActive ? 'Active' : 'Maintenance'}
          </span>
        </>
      }
    >
      <RoomImageCarousel images={info.images} roomName={info.name} height={240} autoScroll={false} />

      <h2 id="rv-room-info-title" className="rv-admin-view-title">
        {info.name}
      </h2>
      <p className="rv-admin-view-text">{info.description ?? 'No description added yet.'}</p>

      <section className="rv-admin-view-section" aria-labelledby="rv-room-info-details">
        <h3 id="rv-room-info-details">Details</h3>
        <dl className="rv-admin-view-fields">
          {info.details.map((row) => (
            <div key={row.label} className="rv-admin-view-field">
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {info.features.length > 0 && (
        <section className="rv-admin-view-section" aria-labelledby="rv-room-info-features">
          <h3 id="rv-room-info-features">Features</h3>
          <dl className="rv-admin-view-fields">
            {info.features.map((row) => (
              <div key={row.label} className="rv-admin-view-field">
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <section className="rv-admin-view-section" aria-labelledby="rv-room-info-amenities">
        <h3 id="rv-room-info-amenities">Amenities</h3>
        {info.amenities.length > 0 ? (
          <ul className="rv-admin-view-chips">
            {info.amenities.map((amenity, index) => (
              <li key={`${index}-${amenity}`}>{amenity}</li>
            ))}
          </ul>
        ) : (
          <p className="rv-admin-view-text">No amenities listed.</p>
        )}
      </section>
    </AdminViewDialog>
  );
}
