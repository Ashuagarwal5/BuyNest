/**
 * What a failed request means for the rider. The customer app's list does not know the rider codes, and treats an
 * unknown code as "maybe done"; here every answer falls into one category, by the rider plan (section 5).
 *
 * The line that matters most: OUTCOME_UNKNOWN (the server may have done it) against everything else (it did not).
 * Plain TypeScript with relative imports only: the backend's tests check this list against the backend's codes.
 */
import { Strings } from '../../constants/strings';

export type ErrorCategory =
  /** Wrong email or password, or not a rider account (the server does not say which). */
  | 'SIGN_IN_REFUSED'
  /** The session ended: signed out elsewhere, expired, password reset, account switched off. */
  | 'SESSION_ENDED'
  /** Signed in, but not as a rider. */
  | 'NOT_A_RIDER'
  | 'RATE_LIMITED'
  /** The request itself was wrong; the app should never send one. */
  | 'INVALID_REQUEST'
  /** Finished, moved to someone else, or never this rider's. */
  | 'NOT_ON_LIST'
  /** The server has no such address: the app and the server are of different versions. */
  | 'OUT_OF_STEP'
  /** The task changed after the phone loaded it (attempt key). */
  | 'STALE_TASK'
  /** The task's state does not allow it. */
  | 'STATE_REFUSAL'
  /** The same request key was used with other details. Needs the shop; should never happen. */
  | 'KEY_REUSED'
  /** A business rule said no. */
  | 'BUSINESS_REFUSAL'
  /** A definite no with a code this app does not know. */
  | 'UNEXPECTED_REFUSAL'
  /** No answer, or one that does not say whether it was done. Never treated as a refusal. */
  | 'OUTCOME_UNKNOWN'
  /** A problem on this phone; nothing was sent. */
  | 'DEVICE';

/** Problems on the phone or on the way, instead of a proper server answer. */
export type ClientErrorCode =
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'SERVER_ERROR'
  | 'MALFORMED_RESPONSE'
  | 'UNKNOWN_ERROR'
  | 'CONFIGURATION_ERROR'
  | 'STORAGE_ERROR'
  | 'SIGN_OUT_FAILED'
  /** Someone else is signed in now, so nothing was sent for the earlier rider. */
  | 'OTHER_RIDER';

const CLIENT_CATEGORY: Record<ClientErrorCode, ErrorCategory> = {
  NETWORK_ERROR: 'OUTCOME_UNKNOWN',
  TIMEOUT: 'OUTCOME_UNKNOWN',
  SERVER_ERROR: 'OUTCOME_UNKNOWN',
  MALFORMED_RESPONSE: 'OUTCOME_UNKNOWN',
  UNKNOWN_ERROR: 'OUTCOME_UNKNOWN',
  CONFIGURATION_ERROR: 'DEVICE',
  STORAGE_ERROR: 'DEVICE',
  SIGN_OUT_FAILED: 'DEVICE',
  OTHER_RIDER: 'DEVICE',
};

/** Every code the rider endpoints can answer with (Backend/src/lib/errors.ts), except 5xx ones: those are unknown. */
export const SERVER_CODE_CATEGORY: Readonly<Record<string, ErrorCategory>> = {
  INVALID_CREDENTIALS: 'SIGN_IN_REFUSED',
  UNAUTHENTICATED: 'SESSION_ENDED',
  FORBIDDEN: 'NOT_A_RIDER',
  ORIGIN_NOT_ALLOWED: 'NOT_A_RIDER',
  TOO_MANY_REQUESTS: 'RATE_LIMITED',
  VALIDATION_ERROR: 'INVALID_REQUEST',
  INVALID_JSON: 'INVALID_REQUEST',
  PAYLOAD_TOO_LARGE: 'INVALID_REQUEST',
  ORDER_NOT_FOUND: 'NOT_ON_LIST',
  RETURN_NOT_FOUND: 'NOT_ON_LIST',
  ROUTE_NOT_FOUND: 'OUT_OF_STEP',
  TASK_CHANGED: 'STALE_TASK',
  INVALID_ORDER_TRANSITION: 'STATE_REFUSAL',
  INVALID_PAYMENT_TRANSITION: 'STATE_REFUSAL',
  RETURN_CONFLICT: 'STATE_REFUSAL',
  RETURN_NOT_ALLOWED: 'STATE_REFUSAL',
  RETURN_INVALID_TIME: 'STATE_REFUSAL',
  IDEMPOTENCY_CONFLICT: 'KEY_REUSED',
  LOCATION_NOT_CHECKED: 'BUSINESS_REFUSAL',
  PAYMENT_NOT_ALLOWED: 'BUSINESS_REFUSAL',
  PAYMENT_NOT_FOUND: 'BUSINESS_REFUSAL',
  REFUND_LIMIT_EXCEEDED: 'BUSINESS_REFUSAL',
  CASH_LIMIT_EXCEEDED: 'BUSINESS_REFUSAL',
  ORDER_CORRECTION_NOT_ALLOWED: 'BUSINESS_REFUSAL',
  RIDER_NOT_AVAILABLE: 'BUSINESS_REFUSAL',
  ASSIGNMENT_NOT_ALLOWED: 'BUSINESS_REFUSAL',
  REASON_REQUIRED: 'BUSINESS_REFUSAL',
  INVENTORY_MISMATCH: 'BUSINESS_REFUSAL',
  STOCK_NOT_RECEIVED: 'BUSINESS_REFUSAL',
  // The delivery code and the open-box check: the server's words say what to do next (send a new one, wait, call the shop).
  VERIFICATION_REQUIRED: 'BUSINESS_REFUSAL',
  VERIFICATION_CODE_INVALID: 'BUSINESS_REFUSAL',
  VERIFICATION_CODE_EXPIRED: 'BUSINESS_REFUSAL',
  VERIFICATION_LOCKED: 'BUSINESS_REFUSAL',
  VERIFICATION_RESEND_TOO_SOON: 'BUSINESS_REFUSAL',
  OPEN_BOX_CHECK_REQUIRED: 'BUSINESS_REFUSAL',
  // The shop's own: refused goods wait to be checked.
  GOODS_NEED_CHECKING: 'BUSINESS_REFUSAL',
  // A replacement for a faulty item that is not ready to go out.
  AWAITING_STOCK: 'BUSINESS_REFUSAL',
  // A swap was recorded as a plain delivery, for example by an app from before swaps.
  SWAP_REQUIRED: 'BUSINESS_REFUSAL',
  REPLACEMENT_NOT_ELIGIBLE: 'BUSINESS_REFUSAL',
  // Sent to the shop with "Send to the shop": never applied after that.
  OPERATION_REPORTED: 'BUSINESS_REFUSAL',
  // The shop's own answers when it closes such an update; a rider never gets them.
  OPERATION_ALREADY_SETTLED: 'BUSINESS_REFUSAL',
  SETTLEMENT_NOT_ALLOWED: 'BUSINESS_REFUSAL',
  SETTLEMENT_NOT_FOUND: 'BUSINESS_REFUSAL',
};

const isClientCode = (code: string): code is ClientErrorCode => Object.hasOwn(CLIENT_CATEGORY, code);

/**
 * `status` is the server's HTTP status for an answer in the API's own error format, and undefined otherwise. Only
 * a 4xx in that format is a definite no; a 5xx may have happened after the work was done, whatever its code.
 */
export function classifyError(code: string, status?: number): ErrorCategory {
  if (isClientCode(code)) return CLIENT_CATEGORY[code];
  if (status === undefined || status < 400 || status >= 500) return 'OUTCOME_UNKNOWN';
  return Object.hasOwn(SERVER_CODE_CATEGORY, code) ? SERVER_CODE_CATEGORY[code]! : 'UNEXPECTED_REFUSAL';
}

const CLIENT_MESSAGE: Record<ClientErrorCode, string> = {
  NETWORK_ERROR: Strings.errors.network,
  TIMEOUT: Strings.errors.timeout,
  SERVER_ERROR: Strings.errors.server,
  MALFORMED_RESPONSE: Strings.errors.malformed,
  UNKNOWN_ERROR: Strings.errors.unknown,
  CONFIGURATION_ERROR: Strings.errors.configuration,
  STORAGE_ERROR: Strings.errors.storage,
  SIGN_OUT_FAILED: Strings.errors.signOutFailed,
  OTHER_RIDER: Strings.errors.unknown,
};

const CATEGORY_MESSAGE: Record<ErrorCategory, string> = {
  SIGN_IN_REFUSED: Strings.errors.signInRefused,
  SESSION_ENDED: Strings.errors.sessionEnded,
  NOT_A_RIDER: Strings.errors.notRider,
  RATE_LIMITED: Strings.errors.rateLimited,
  INVALID_REQUEST: Strings.errors.invalidRequest,
  NOT_ON_LIST: Strings.errors.notOnList,
  OUT_OF_STEP: Strings.errors.outOfStep,
  STALE_TASK: Strings.errors.staleTask,
  STATE_REFUSAL: Strings.errors.refused,
  KEY_REUSED: Strings.errors.keyReused,
  BUSINESS_REFUSAL: Strings.errors.refused,
  UNEXPECTED_REFUSAL: Strings.errors.refused,
  OUTCOME_UNKNOWN: Strings.errors.server,
  DEVICE: Strings.errors.unknown,
};

/** These carry specifics the app cannot know ("The most you can collect is ₹450"), so the server's words are shown. */
const SHOW_SERVER_MESSAGE: ReadonlySet<ErrorCategory> = new Set<ErrorCategory>(['STATE_REFUSAL', 'BUSINESS_REFUSAL', 'UNEXPECTED_REFUSAL']);

/** "40 seconds" or "15 minutes", rounded up so the rider never tries too early. */
export function waitText(seconds: number): string {
  return seconds < 60 ? Strings.errors.seconds(Math.max(1, Math.ceil(seconds))) : Strings.errors.minutes(Math.ceil(seconds / 60));
}

type ApiErrorOptions = {
  /** Only for an answer in the API's own error format. */
  status?: number | undefined;
  serverMessage?: string | undefined;
  details?: unknown;
  /** From the Retry-After header of a "too many attempts" answer. */
  retryAfterSeconds?: number | undefined;
};

function messageFor(code: string, category: ErrorCategory, options: ApiErrorOptions): string {
  if (isClientCode(code)) return CLIENT_MESSAGE[code];
  if (category === 'RATE_LIMITED' && options.retryAfterSeconds !== undefined) {
    return Strings.errors.rateLimitedWait(waitText(options.retryAfterSeconds));
  }
  if (SHOW_SERVER_MESSAGE.has(category) && options.serverMessage) return options.serverMessage;
  return CATEGORY_MESSAGE[category];
}

/** Every failed API call rejects with one of these; `message` is always safe to show. */
export class ApiError extends Error {
  readonly code: string;
  readonly category: ErrorCategory;
  readonly status: number | undefined;
  readonly details: unknown;

  constructor(code: string, options: ApiErrorOptions = {}) {
    const category = classifyError(code, options.status);
    super(messageFor(code, category, options));
    this.name = 'ApiError';
    this.code = code;
    this.category = category;
    this.status = options.status;
    this.details = options.details;
  }

  /** True when the server may have acted on the request although no definite answer came back. */
  get isOutcomeUnknown(): boolean {
    return this.category === 'OUTCOME_UNKNOWN';
  }

  /** True when this phone must forget the sign-in and everything it shows. */
  get endsSession(): boolean {
    return this.category === 'SESSION_ENDED' || this.category === 'NOT_A_RIDER';
  }
}

export function toApiError(error: unknown): ApiError {
  return error instanceof ApiError ? error : new ApiError('UNKNOWN_ERROR');
}
