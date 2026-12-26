/**
 * A refusal from the Hadir API (or a network failure after the retries).
 * Branch on `code` (e.g. `validation_failed`, `outside_window`), never on the message.
 */
export class HadirError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
    public readonly messageAr?: string,
    public readonly messageEn?: string,
    public readonly details?: Record<string, unknown>,
    public readonly retryAfter?: number,
  ) {
    super(message);
    this.name = 'HadirError';
  }
}
