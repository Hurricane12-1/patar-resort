import { useEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Room } from '../lib/guestRooms';
import { formatOfferingBadge } from '../lib/offeringSpecs';
import { PREVIEW_WIDTH, previewPlacement, type PreviewAnchor } from '../lib/roomPreview';

interface RoomHoverPreviewProps {
  room: Room;
  className: string;
  children: ReactNode;
}

function RoomPreviewPopup({ room, anchor }: { room: Room; anchor: PreviewAnchor }) {
  const placement = previewPlacement(anchor, window.innerWidth);
  const price = room.rate_php ?? 0;
  const facts = [
    room.capacity ? `Up to ${room.capacity} guests` : null,
    room.beds_count ? `${room.beds_count} ${room.beds_count === 1 ? 'bed' : 'beds'}` : null,
    room.baths_count ? `${room.baths_count} ${room.baths_count === 1 ? 'bathroom' : 'bathrooms'}` : null,
  ].filter((fact): fact is string => fact !== null);
  const amenities = (room.amenities ?? []).slice(0, 3);

  return createPortal(
    <div
      role="tooltip"
      className="pointer-events-none fixed z-[120] rounded-2xl border border-white/15 bg-[#0B1426] p-4 text-white shadow-2xl"
      style={{
        left: placement.left,
        top: placement.top,
        width: PREVIEW_WIDTH,
        transform: placement.above ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
      }}
    >
      <span className="block font-mono text-[10px] font-bold uppercase tracking-widest text-cyan">
        ✦ {formatOfferingBadge(room.offering_type || 'room', room.category)}
      </span>
      <span className="mt-1 block font-serif text-lg leading-tight text-white">{room.name}</span>
      {price > 0 && (
        <span className="mt-1 block font-serif text-cyan">
          ₱{price.toLocaleString()} <span className="font-sans text-[11px] text-white/70">/ night</span>
        </span>
      )}
      {facts.length > 0 && <span className="mt-2 block text-xs text-white/80">{facts.join(' · ')}</span>}
      {amenities.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs text-slate-200">
          {amenities.map((amenity, index) => (
            <li key={`${index}-${amenity}`}>✓ {amenity}</li>
          ))}
        </ul>
      )}
    </div>,
    document.body
  );
}

export default function RoomHoverPreview({ room, className, children }: RoomHoverPreviewProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<PreviewAnchor | null>(null);

  useEffect(() => {
    if (!anchor) return;
    const close = () => setAnchor(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [anchor]);

  const open = () => {
    if (wrapperRef.current) setAnchor(wrapperRef.current.getBoundingClientRect());
  };

  return (
    <div
      ref={wrapperRef}
      className={className}
      onMouseEnter={() => {
        if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) open();
      }}
      onMouseLeave={() => setAnchor(null)}
      onFocus={(event: FocusEvent<HTMLDivElement>) => {
        if (event.target instanceof HTMLElement && event.target.matches(':focus-visible')) open();
      }}
      onBlur={() => setAnchor(null)}
    >
      {children}
      {anchor && <RoomPreviewPopup room={room} anchor={anchor} />}
    </div>
  );
}
