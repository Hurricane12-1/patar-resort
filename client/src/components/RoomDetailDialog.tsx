import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import RoomPhoto from './guest/RoomPhoto';
import type { Room } from '../lib/guestRooms';
import { formatOfferingBadge } from '../lib/offeringSpecs';

const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

interface RoomDetailDialogProps {
  room: Room;
  onClose: () => void;
  onBook: (room: Room) => void;
}

/** One room's details in a dialog. A field the room does not have is left out, never filled in. */
export default function RoomDetailDialog({ room, onClose, onBook }: RoomDetailDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [photoIndex, setPhotoIndex] = useState(0);

  const photos = room.images && room.images.length > 0 ? room.images : room.image_url ? [room.image_url] : [];
  const mainPhoto = photos[photoIndex] ?? '';
  const price = Number(room.rate_php) || 0;
  const badge = formatOfferingBadge(room.offering_type || 'room', room.category);

  const facts: { label: string; value: string }[] = [];
  if (room.capacity) facts.push({ label: 'Guests', value: `Up to ${room.capacity}` });
  if (room.beds_count) facts.push({ label: 'Beds', value: String(room.beds_count) });
  if (room.baths_count) facts.push({ label: 'Bathrooms', value: String(room.baths_count) });

  useEffect(() => {
    const returnFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      returnFocusTo?.focus({ preventScroll: true });
    };
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = items[0];
    const last = items[items.length - 1];
    if (!first) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-end justify-center sm:items-center sm:p-6">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close room details"
        onClick={onClose}
        className="absolute inset-0 cursor-pointer bg-black/70"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="room-detail-title"
        onKeyDown={handleKeyDown}
        className="relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#0B1120] text-white shadow-2xl sm:max-w-2xl sm:rounded-3xl"
      >
        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-8">
          <div className="flex items-center justify-between gap-4">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-cyan">✦ {badge}</span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close room details"
              className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/20 text-xl leading-none text-white transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>

          <div className="relative mt-4 aspect-[4/3] w-full overflow-hidden rounded-2xl bg-[#060B18] sm:aspect-[2/1]">
            <RoomPhoto room={{ ...room, image_url: mainPhoto }} alt={room.name} className="absolute inset-0 h-full w-full object-cover" />
          </div>

          {photos.length > 1 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {photos.map((src, index) => (
                <button
                  key={`${index}-${src}`}
                  type="button"
                  onClick={() => setPhotoIndex(index)}
                  aria-label={`Show photo ${index + 1} of ${photos.length}`}
                  aria-pressed={index === photoIndex}
                  className={`h-14 w-20 cursor-pointer overflow-hidden rounded-lg border-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan ${
                    index === photoIndex ? 'border-cyan' : 'border-transparent hover:border-white/40'
                  }`}
                >
                  <RoomPhoto room={{ ...room, image_url: src }} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}

          <h2 id="room-detail-title" className="mt-5 font-serif text-3xl leading-tight text-white sm:text-4xl">
            {room.name}
          </h2>
          {price > 0 && (
            <p className="mt-2 font-serif text-xl text-cyan">
              ₱{price.toLocaleString()} <span className="font-sans text-sm text-slate-300">/ night</span>
            </p>
          )}

          {facts.length > 0 && (
            <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {facts.map((fact) => (
                <div key={fact.label} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-300">{fact.label}</dt>
                  <dd className="mt-1 text-base font-semibold text-white">{fact.value}</dd>
                </div>
              ))}
            </dl>
          )}

          {room.description && (
            <p className="mt-5 whitespace-pre-line text-sm leading-relaxed text-slate-300">{room.description}</p>
          )}

          {room.amenities && room.amenities.length > 0 && (
            <section aria-labelledby="room-detail-amenities" className="mt-6">
              <h3 id="room-detail-amenities" className="font-sans text-xs font-bold uppercase tracking-wider text-cyan">
                Amenities
              </h3>
              <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {room.amenities.map((amenity, index) => (
                  <li key={`${index}-${amenity}`} className="flex items-start gap-2 text-sm text-slate-200">
                    <span aria-hidden="true" className="text-cyan">✓</span>
                    <span>{amenity}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="flex items-center border-t border-white/10 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 sm:px-8">
          <button
            type="button"
            onClick={() => onBook(room)}
            className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-full bg-cyan px-6 text-sm font-bold text-[#060B18] transition hover:bg-cyan/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1120] sm:w-auto"
          >
            Book this room
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
