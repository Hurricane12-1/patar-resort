export interface TicketCountSummary {
  open: number;
  inProgress: number;
  resolved: number;
  closed: number;
  active: number;
}

/**
 * Summarizes guest support tickets by lifecycle status.
 * Active tickets (`open` + `in_progress`) drive the Ticket Ledger attention badge.
 */
export function summarizeTicketCounts(
  tickets: ReadonlyArray<{ status?: string | null }> | null | undefined
): TicketCountSummary {
  const summary: TicketCountSummary = {
    open: 0,
    inProgress: 0,
    resolved: 0,
    closed: 0,
    active: 0,
  };
  if (!Array.isArray(tickets)) return summary;
  for (const ticket of tickets) {
    const status = String(ticket?.status || '').trim().toLowerCase();
    if (status === 'open') summary.open += 1;
    else if (status === 'in_progress') summary.inProgress += 1;
    else if (status === 'resolved') summary.resolved += 1;
    else if (status === 'closed') summary.closed += 1;
  }
  summary.active = summary.open + summary.inProgress;
  return summary;
}

/**
 * Counts active (`open` or `in_progress`) guest tickets that require staff attention.
 */
export function countOpenTickets(
  tickets: ReadonlyArray<{ status?: string | null }> | null | undefined
): number {
  return summarizeTicketCounts(tickets).active;
}

export const TICKET_LEDGER_PAGE_SIZE = 10;

export interface PaginatedSlice<T> {
  items: T[];
  page: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
}

/**
 * Slices a filtered ticket list to at most `pageSize` (default 10) rows for paged table display.
 */
export function paginateTickets<T>(
  items: ReadonlyArray<T>,
  requestedPage: number,
  pageSize: number = TICKET_LEDGER_PAGE_SIZE
): PaginatedSlice<T> {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const page = Math.min(totalPages, Math.max(1, Math.floor(requestedPage || 1)));
  const offset = (page - 1) * safeSize;
  const sliced = items.slice(offset, offset + safeSize);
  return {
    items: sliced,
    page,
    totalPages,
    totalItems,
    startIndex: totalItems === 0 ? 0 : offset + 1,
    endIndex: offset + sliced.length,
  };
}
