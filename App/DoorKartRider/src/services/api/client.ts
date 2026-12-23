import { API_CONFIG_ERROR, API_V1_URL, REQUEST_TIMEOUT_MS } from '@/services/api/config';
import { asObject } from '@/services/api/parse';
import { withRequestTimeout } from '@/services/api/request-lifecycle';
import { ApiError } from '@/services/api/rider-errors';

type RequestOptions<T> = {
  method?: 'GET' | 'POST';
  /** Sent as JSON. */
  body?: unknown;
  /** The rider's sign-in token. */
  token?: string;
  /** Lets a screen cancel the request when it goes away. */
  signal?: AbortSignal;
  /** Validates and converts the `data` field of a successful response. */
  parse: (data: unknown) => T;
};

let hasReportedConfigError = false;

/**
 * The only function that talks to the network. It resolves with parsed data or rejects
 * with an ApiError; it never resolves with an error shape and never throws anything else.
 *
 * Nothing about a request or response is logged: they carry addresses, phone numbers and
 * the sign-in token. The one message below is about the app's own configuration.
 */
export async function apiRequest<T>(path: string, options: RequestOptions<T>): Promise<T> {
  if (API_CONFIG_ERROR) {
    if (!hasReportedConfigError) {
      hasReportedConfigError = true;
      console.error(`[api] ${API_CONFIG_ERROR}`);
    }
    throw new ApiError('CONFIGURATION_ERROR');
  }

  const { response, payload } = await withRequestTimeout(
    async (signal) => {
      const response = await fetch(`${API_V1_URL}${path}`, {
        method: options.method ?? 'GET',
        headers: {
          Accept: 'application/json',
          ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(options.token === undefined ? {} : { Authorization: `Bearer ${options.token}` }),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        // The backend never reads cookies here; never send or keep any.
        credentials: 'omit',
        signal,
      });
      // Read inside the try: the timeout also has to cover a body that never finishes.
      const payload: unknown = await response.json().catch(() => undefined);
      return { response, payload };
    },
    options.signal,
    REQUEST_TIMEOUT_MS,
  );

  if (!response.ok) {
    throw toErrorFromResponse(response.status, payload, response.headers.get('Retry-After'));
  }

  const envelope = asObject(payload);
  if (envelope.success !== true) {
    throw new ApiError('MALFORMED_RESPONSE');
  }
  try {
    return options.parse(envelope.data);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('MALFORMED_RESPONSE');
  }
}

function toErrorFromResponse(status: number, payload: unknown, retryAfter: string | null): ApiError {
  if (typeof payload === 'object' && payload !== null && 'error' in payload) {
    const error = (payload as { error: unknown }).error;
    if (typeof error === 'object' && error !== null) {
      const { code, message, details } = error as Record<string, unknown>;
      if (typeof code === 'string') {
        const seconds = Number(retryAfter);
        return new ApiError(code, {
          status,
          serverMessage: typeof message === 'string' ? message : undefined,
          details,
          retryAfterSeconds: retryAfter !== null && Number.isFinite(seconds) && seconds > 0 ? seconds : undefined,
        });
      }
    }
  }
  // Not our API's error format: a proxy page, a crashed server, a wrong address.
  return new ApiError(status >= 500 ? 'SERVER_ERROR' : 'UNKNOWN_ERROR');
}
