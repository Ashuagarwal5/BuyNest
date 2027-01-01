import { useRef, useState } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { newRequestId } from '@/features/returns/return-request-model';
import { type ApiError, toApiError } from '@/services/api/api-error';

type Draft<Body> = { ok: true; body: Body } | { ok: false; message: string };

type Options<Body, Result> = {
  token: string;
  send: (body: Body & { clientRequestId: string }) => Promise<Result>;
  describeFailure: (error: ApiError) => string;
};

/**
 * Sends a form once, however often the answer gets lost. While an answer is unconfirmed (`uncertain`) the form stays
 * frozen, and trying again sends exactly the same request, which the server recognises by its id.
 */
export function useSafeRequest<Body, Result>({ token, send, describeFailure }: Options<Body, Result>) {
  const { expireSession } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [sent, setSent] = useState<Result | null>(null);
  const pending = useRef<(Body & { clientRequestId: string }) | null>(null);
  const inFlight = useRef(false);

  const submit = async (check: () => Draft<Body>) => {
    if (inFlight.current) return;
    if (!pending.current) {
      const draft = check();
      if (!draft.ok) {
        setError(draft.message);
        return;
      }
      pending.current = { clientRequestId: newRequestId(), ...draft.body };
    }
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await send(pending.current);
      pending.current = null;
      setUncertain(false);
      setSent(result);
    } catch (failure) {
      const apiError = toApiError(failure);
      if (apiError.status === 401) await expireSession(token);
      if (apiError.isOutcomeUnknown) {
        setUncertain(true);
        setError('We could not confirm that your request reached the shop. Try again: the same request is sent, so it can never be sent twice.');
      } else {
        pending.current = null;
        setUncertain(false);
        setError(describeFailure(apiError));
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  /** Gives up on the unconfirmed request so the form can be changed: an order holds one open case, so no second one can start. */
  const change = () => {
    pending.current = null;
    setUncertain(false);
    setError('');
  };

  return { busy, uncertain, error, sent, frozen: busy || uncertain, submit, change };
}
