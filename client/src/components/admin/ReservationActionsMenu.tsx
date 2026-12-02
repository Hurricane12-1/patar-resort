import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  filterReservationActionGroups,
  findTypeaheadIndex,
  getMenuKeyIndex,
  getMenuPlacement,
  getReservationActionGroups,
  type MenuPlacement,
  type ReservationActionKey,
} from '../../lib/reservationActionsMenu';
import '../../styles/reservation-actions-menu.css';

type ReservationActionsMenuProps = {
  guestName: string;
  status?: string | null;
  paymentStatus?: string | null;
  isLightMode: boolean;
  onSelect: (action: ReservationActionKey) => void;
  excludedKeys?: ReservationActionKey[];
};

const LIGHT_THEME = {
  '--ram-surface': '#FFFFFF',
  '--ram-text': '#0F172A',
  '--ram-muted': '#475569',
  '--ram-border': '#718096',
  '--ram-divider': '#E2E8F0',
  '--ram-accent': '#006699',
  '--ram-danger': '#B91C1C',
  '--ram-hover': '#F1F5F9',
  '--ram-danger-hover': '#FEF2F2',
} as CSSProperties;

const DARK_THEME = {
  '--ram-surface': '#1E293B',
  '--ram-text': '#F8FAFC',
  '--ram-muted': '#CBD5E1',
  '--ram-border': '#718096',
  '--ram-divider': '#334155',
  '--ram-accent': '#38BDF8',
  '--ram-danger': '#FCA5A5',
  '--ram-hover': '#334155',
  '--ram-danger-hover': '#422027',
} as CSSProperties;

function placementStyle(placement: MenuPlacement | null, triggerWidth: number): CSSProperties {
  if (!placement) return { top: 0, left: 0, width: triggerWidth, visibility: 'hidden' };
  return {
    top: placement.top,
    bottom: placement.bottom,
    left: placement.left,
    width: placement.width,
    maxHeight: placement.maxHeight,
  };
}

export default function ReservationActionsMenu({
  guestName,
  status,
  paymentStatus,
  isLightMode,
  onSelect,
  excludedKeys = [],
}: ReservationActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<MenuPlacement | null>(null);
  const [triggerWidth, setTriggerWidth] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingFocusRef = useRef<'first' | 'last' | null>(null);
  const menuId = useId();
  const theme = isLightMode ? LIGHT_THEME : DARK_THEME;
  const groups = filterReservationActionGroups(getReservationActionGroups({ status, paymentStatus }), excludedKeys);
  const items = groups.flatMap((group) => group.items);
  const itemCount = items.length;

  const closeMenu = useCallback((restoreFocus: boolean) => {
    const focusWasInMenu = menuRef.current?.contains(document.activeElement) ?? false;
    pendingFocusRef.current = null;
    setOpen(false);
    setPlacement(null);
    if (restoreFocus || focusWasInMenu) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const updatePlacement = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;
    const rect = trigger.getBoundingClientRect();
    const viewport = { width: document.documentElement.clientWidth, height: window.innerHeight };
    setPlacement(
      getMenuPlacement(
        { top: rect.top, bottom: rect.bottom, left: rect.left, width: rect.width },
        viewport,
        menu.scrollHeight,
      ),
    );
  }, []);

  const openMenu = (focusTarget: 'first' | 'last') => {
    const trigger = triggerRef.current;
    trigger?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    pendingFocusRef.current = focusTarget;
    setTriggerWidth(trigger?.offsetWidth ?? 0);
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (open) updatePlacement();
  }, [open, updatePlacement]);

  useEffect(() => {
    const trigger = triggerRef.current;
    if (!open || !trigger || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) closeMenu(false);
    });
    observer.observe(trigger);
    return () => observer.disconnect();
  }, [open, closeMenu]);

  useEffect(() => {
    if (!placement || !pendingFocusRef.current) return;
    const index = pendingFocusRef.current === 'last' ? itemCount - 1 : 0;
    pendingFocusRef.current = null;
    itemRefs.current[index]?.focus({ preventScroll: true });
  }, [placement, itemCount]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      closeMenu(false);
    };
    // Keeps the list attached to its trigger while the page or the table scrolls.
    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      updatePlacement();
    };
    const handleResize = () => updatePlacement();
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [open, closeMenu, updatePlacement]);

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (open || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    openMenu(event.key === 'ArrowUp' ? 'last' : 'first');
  };

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    const currentIndex = itemRefs.current.findIndex((node) => node !== null && node === document.activeElement);
    const nextIndex = getMenuKeyIndex(currentIndex, event.key, itemCount);
    if (nextIndex !== null) {
      event.preventDefault();
      itemRefs.current[nextIndex]?.focus({ preventScroll: true });
      return;
    }
    if (/^\S$/.test(event.key) && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const typeaheadIndex = findTypeaheadIndex(items.map((item) => item.label), currentIndex, event.key);
      if (typeaheadIndex !== null) {
        event.preventDefault();
        itemRefs.current[typeaheadIndex]?.focus({ preventScroll: true });
      }
    }
  };

  const handleSelect = (action: ReservationActionKey) => {
    closeMenu(true);
    onSelect(action);
  };

  return (
    <div className="ram-root" style={theme}>
      <button
        ref={triggerRef}
        type="button"
        className="ram-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Actions for ${guestName}`}
        onClick={() => (open ? closeMenu(false) : openMenu('first'))}
        onKeyDown={handleTriggerKeyDown}
      >
        <span>Actions</span>
        <i className="fas fa-chevron-down ram-trigger-chevron" aria-hidden="true" />
      </button>
      {/* Portalled so the scrolling table cannot clip the list. */}
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={`Actions for ${guestName}`}
            className="ram-menu"
            style={{ ...theme, ...placementStyle(placement, triggerWidth) }}
            onKeyDown={handleMenuKeyDown}
          >
            {groups.map((group, groupIndex) => (
              <Fragment key={group.id}>
                {groupIndex > 0 && <div className="ram-separator" role="separator" />}
                {group.items.map((item) => {
                  const index = items.indexOf(item);
                  return (
                    <button
                      key={item.key}
                      ref={(node) => {
                        itemRefs.current[index] = node;
                      }}
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      className={item.danger ? 'ram-item ram-item--danger' : 'ram-item'}
                      onClick={() => handleSelect(item.key)}
                    >
                      <i className={`fas ${item.icon} ram-item-icon`} aria-hidden="true" />
                      <span className="ram-item-text">
                        <span>
                          {item.label}
                          {item.suffix && <span className="ram-item-suffix">{item.suffix}</span>}
                        </span>
                        {item.note && <span className="ram-item-note">{item.note}</span>}
                      </span>
                    </button>
                  );
                })}
              </Fragment>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
