export type ErrorCode = 'VALIDATION' | 'NOT_FOUND' | 'FORBIDDEN' | 'CONFLICT' | 'PERIOD_LOCKED' | 'INTERNAL'

/** An expected, user-facing error. Anything else is reported as INTERNAL. */
export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly issues?: { path: string; message: string }[]
  ) {
    super(message)
    this.name = 'AppError'
  }
}
