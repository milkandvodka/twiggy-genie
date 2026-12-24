/** Every expected failure in the app. `code` is for programs, `message` is written for the person ordering. */
export type ErrorCode =
  | 'INVALID_INPUT' | 'UNAUTHORIZED' | 'NOT_FOUND' | 'RATE_LIMITED' | 'UNAVAILABLE'
  | 'RESTAURANT_CLOSED' | 'ALLERGEN_CONFLICT' | 'DIET_CONFLICT' | 'DIFFERENT_RESTAURANT' | 'OUT_OF_DELIVERY_AREA'
  | 'CART_EMPTY' | 'QUANTITY_LIMIT'
  | 'CONFIRMATION_INVALID' | 'CONFIRMATION_EXPIRED' | 'CONFIRMATION_USED' | 'CART_CHANGED' | 'ACKNOWLEDGEMENT_REQUIRED'
  | 'CANNOT_CANCEL';

const HTTP_STATUS: Partial<Record<ErrorCode, number>> = {
  INVALID_INPUT: 400, UNAUTHORIZED: 401, NOT_FOUND: 404, RATE_LIMITED: 429, UNAVAILABLE: 503,
};

export class AppError extends Error {
  constructor(readonly code: ErrorCode, message: string, readonly details?: Record<string, unknown>) {
    super(message);
  }
  get status(): number {
    return HTTP_STATUS[this.code] ?? 409;
  }
  toJSON() {
    return { code: this.code, message: this.message, ...this.details };
  }
}
