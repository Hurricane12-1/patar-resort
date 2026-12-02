export type ReservationActionKey =
  | 'view'
  | 'edit'
  | 'receipt'
  | 'timeline'
  | 'checked_in'
  | 'checked_out'
  | 'confirmed'
  | 'pending'
  | 'on_hold'
  | 'maintenance'
  | 'no_show'
  | 'refund_request'
  | 'refund_confirm'
  | 'cancelled'
  | 'remove';

export type ReservationActionItem = {
  key: ReservationActionKey;
  label: string;
  suffix: string;
  icon: string;
  danger: boolean;
  note?: string;
};

export type ReservationActionGroup = {
  id: 'routine' | 'status' | 'refund' | 'destructive';
  items: ReservationActionItem[];
};

export type ReservationState = {
  status?: string | null;
  paymentStatus?: string | null;
};

export type MenuTriggerBox = {
  top: number;
  bottom: number;
  left: number;
  width: number;
};

export type MenuViewport = {
  width: number;
  height: number;
};

export type MenuPlacement = {
  side: 'above' | 'below';
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
};

const MENU_GAP = 6;
const VIEWPORT_EDGE = 8;
const MIN_MENU_HEIGHT = 160;

export function getReservationActionGroups({ status, paymentStatus }: ReservationState): ReservationActionGroup[] {
  const activeTag = (isCurrent: boolean, tag = ' (Active)') => (isCurrent ? tag : '');
  return [
    {
      id: 'routine',
      items: [
        { key: 'view', label: 'View details', suffix: '', icon: 'fa-eye', danger: false },
        { key: 'edit', label: 'Edit Reservation', suffix: '', icon: 'fa-pen-to-square', danger: false },
        { key: 'receipt', label: 'Receipt & Folio', suffix: '', icon: 'fa-receipt', danger: false },
        { key: 'timeline', label: 'Status Timeline', suffix: '', icon: 'fa-clock-rotate-left', danger: false },
      ],
    },
    {
      id: 'status',
      items: [
        { key: 'checked_in', label: 'Check-in', suffix: activeTag(status === 'checked_in'), icon: 'fa-door-open', danger: false },
        { key: 'checked_out', label: 'Check-out', suffix: activeTag(status === 'checked_out'), icon: 'fa-door-closed', danger: false },
        { key: 'confirmed', label: 'Confirm', suffix: activeTag(status === 'confirmed'), icon: 'fa-circle-check', danger: false },
        { key: 'pending', label: 'Mark Pending', suffix: activeTag(status === 'pending'), icon: 'fa-hourglass-half', danger: false },
        { key: 'on_hold', label: 'Put On Hold', suffix: activeTag(status === 'on_hold'), icon: 'fa-circle-pause', danger: false },
        { key: 'maintenance', label: 'Mark Under Maintenance', suffix: activeTag(status === 'maintenance'), icon: 'fa-wrench', danger: false },
        { key: 'no_show', label: 'Mark No-Show', suffix: activeTag(status === 'no_show'), icon: 'fa-user-slash', danger: false },
      ],
    },
    {
      id: 'refund',
      items: [
        { key: 'refund_request', label: 'Request Refund', suffix: '', icon: 'fa-rotate-left', danger: false },
        { key: 'refund_confirm', label: 'Confirm Refund', suffix: activeTag(paymentStatus === 'refund_pending', ' (Pending)'), icon: 'fa-money-check-dollar', danger: false },
      ],
    },
    {
      id: 'destructive',
      items: [
        { key: 'cancelled', label: 'Cancel', suffix: activeTag(status === 'cancelled', ' (Cancelled)'), icon: 'fa-circle-xmark', danger: true },
        { key: 'remove', label: 'Remove Permanently', suffix: '', icon: 'fa-trash-can', danger: true, note: 'Cannot be undone. You will be asked to confirm first.' },
      ],
    },
  ];
}

export function getMenuPlacement(trigger: MenuTriggerBox, viewport: MenuViewport, naturalHeight: number): MenuPlacement {
  const spaceBelow = viewport.height - trigger.bottom - MENU_GAP - VIEWPORT_EDGE;
  const spaceAbove = trigger.top - MENU_GAP - VIEWPORT_EDGE;
  const below = spaceBelow >= naturalHeight || spaceBelow >= spaceAbove;
  const width = Math.min(trigger.width, viewport.width - VIEWPORT_EDGE * 2);
  const left = Math.min(Math.max(trigger.left, VIEWPORT_EDGE), viewport.width - VIEWPORT_EDGE - width);
  const room = below ? spaceBelow : spaceAbove;
  const maxHeight = Math.max(MIN_MENU_HEIGHT, Math.min(naturalHeight, room));
  if (below) {
    return { side: 'below', top: trigger.bottom + MENU_GAP, left, width, maxHeight };
  }
  return { side: 'above', bottom: viewport.height - trigger.top + MENU_GAP, left, width, maxHeight };
}

export function filterReservationActionGroups(
  groups: ReservationActionGroup[],
  excludedKeys: ReadonlyArray<ReservationActionKey>,
): ReservationActionGroup[] {
  return groups
    .map((group) => ({ ...group, items: group.items.filter((item) => !excludedKeys.includes(item.key)) }))
    .filter((group) => group.items.length > 0);
}

export function getMenuKeyIndex(currentIndex: number, key: string, itemCount: number): number | null {
  if (itemCount === 0) return null;
  switch (key) {
    case 'ArrowDown':
      return currentIndex < 0 ? 0 : (currentIndex + 1) % itemCount;
    case 'ArrowUp':
      return currentIndex < 0 ? itemCount - 1 : (currentIndex - 1 + itemCount) % itemCount;
    case 'Home':
      return 0;
    case 'End':
      return itemCount - 1;
    default:
      return null;
  }
}

export function findTypeaheadIndex(labels: string[], currentIndex: number, character: string): number | null {
  const needle = character.toLowerCase();
  for (let step = 1; step <= labels.length; step++) {
    const index = (currentIndex + step + labels.length) % labels.length;
    if (labels[index].toLowerCase().startsWith(needle)) return index;
  }
  return null;
}
