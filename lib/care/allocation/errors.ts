export type CareAllocationErrorCode =
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "STALE_VERSION"
  | "INVALID_STATE"
  | "BUSINESS_CONFLICT"
  | "VALIDATION"
  | "IDEMPOTENCY_CONFLICT"
  | "UNSUPPORTED";

export class CareAllocationError extends Error {
  constructor(
    message: string,
    public code: CareAllocationErrorCode,
    public details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CareAllocationError";
  }
}

export function httpStatusForAllocationError(
  code: CareAllocationErrorCode,
): number {
  switch (code) {
    case "FORBIDDEN":
      return 403;
    case "NOT_FOUND":
      return 404;
    case "STALE_VERSION":
    case "INVALID_STATE":
    case "BUSINESS_CONFLICT":
    case "IDEMPOTENCY_CONFLICT":
    case "VALIDATION":
      return 409;
    case "UNSUPPORTED":
      return 501;
    default: {
      const _exhaustive: never = code;
      return _exhaustive;
    }
  }
}
