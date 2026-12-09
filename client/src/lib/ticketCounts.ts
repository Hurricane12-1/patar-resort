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
