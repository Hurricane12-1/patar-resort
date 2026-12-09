export const CLOSE_COUNTDOWN_SECONDS = 5;
export const MIN_CLOSE_REASON_LENGTH = 3;

export const CLOSE_REASON_PRESETS: readonly string[] = [
  'Issue settled and confirmed with guest',
  'Guest confirmed update via phone / SMS',
  'Duplicate or superseded ticket',
  'No further response from guest after follow-up',
];

export interface CloseReasonValidation {
  valid: boolean;
  trimmed: string;
  error: string | null;
}

/**
 * Validates that staff provides a meaningful reason before closing a ticket.
 */
export function validateCloseReason(raw: string | null | undefined): CloseReasonValidation {
  const trimmed = String(raw || '').trim();
  if (trimmed.length < MIN_CLOSE_REASON_LENGTH) {
    return {
      valid: false,
      trimmed,
      error: `Please enter a closing comment (at least ${MIN_CLOSE_REASON_LENGTH} characters) explaining why this ticket is being closed.`,
    };
  }
  return { valid: true, trimmed, error: null };
}

/**
 * Extracts the closing comment from ticket events (preferring the latest 'closed' event)
 * or falls back to resolution_note when the ticket is closed.
 */
export function extractClosureComment(
  ticket: { status?: string | null; resolution_note?: string | null } | null | undefined,
  events: ReadonlyArray<{ action?: string | null; note?: string | null }> | null | undefined
): string | null {
  if (Array.isArray(events)) {
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const ev = events[i];
      if (String(ev?.action || '').toLowerCase() === 'closed') {
        const note = String(ev?.note || '').trim();
        if (note) return note;
      }
    }
  }
  if (String(ticket?.status || '').toLowerCase() === 'closed') {
    const fallback = String(ticket?.resolution_note || '').trim();
    if (fallback) return fallback;
  }
  return null;
}
