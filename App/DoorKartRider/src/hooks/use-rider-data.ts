import { useSession } from '@/features/session/session-context';
import { type ApiData, useApiData } from '@/hooks/use-api-data';

/** `useApiData` for the signed-in rider: adds the sign-in token, and signs out when the server says it has ended. */
export function useRiderData<T>(key: string, load: (read: { token: string; signal: AbortSignal }) => Promise<T>): ApiData<T> {
  const { authorized } = useSession();
  return useApiData(key, (signal) => authorized((token) => load({ token, signal })));
}
