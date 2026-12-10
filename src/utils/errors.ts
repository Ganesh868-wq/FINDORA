export type ErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'CONFLICT'
  | 'SERVICE_UNAVAILABLE'
  | 'TIMEOUT'
  | 'UNKNOWN';

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly userMessage: string;
  readonly retryable: boolean;

  constructor(code: ErrorCode, userMessage: string, internalMessage?: string, retryable = false) {
    super(internalMessage ?? userMessage);
    this.name = 'AppError';
    this.code = code;
    this.userMessage = userMessage;
    this.retryable = retryable;
  }
}

export function toSafeUserError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    if (msg.includes('permission-denied') || msg.includes('forbidden')) {
      return new AppError(
        'FORBIDDEN',
        'You do not have permission to perform this action.',
        error.message,
      );
    }
    if (msg.includes('unauthenticated') || msg.includes('auth/')) {
      return new AppError(
        'UNAUTHORIZED',
        'Please sign in to continue.',
        error.message,
      );
    }
    if (msg.includes('resource-exhausted') || msg.includes('rate')) {
      return new AppError(
        'RATE_LIMITED',
        'Too many requests right now. Please wait a moment and try again.',
        error.message,
        true,
      );
    }
    if (msg.includes('timeout') || msg.includes('deadline-exceeded')) {
      return new AppError(
        'TIMEOUT',
        'The request timed out. Please try again.',
        error.message,
        true,
      );
    }
  }

  return new AppError(
    'UNKNOWN',
    'Something went wrong while processing your request. Please try again.',
    error instanceof Error ? error.message : String(error),
  );
}
