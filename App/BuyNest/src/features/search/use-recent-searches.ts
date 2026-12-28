import { useCallback, useEffect, useRef, useState } from 'react';

import { addRecentSearch, parseRecentSearches } from '@/features/search/recent-searches';
import { readJson, removeItem, StorageKeys, writeJson } from '@/services/storage';

/** The customer's last searches, kept only on this phone and removed when they sign out. */
export function useRecentSearches() {
  const [terms, setTerms] = useState<string[]>([]);
  const latest = useRef<string[]>([]);
  const ready = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    ready.current = readJson(StorageKeys.recentSearches).then((saved) => {
      latest.current = saved.ok ? parseRecentSearches(saved.value) : [];
      if (active) setTerms(latest.current);
    });
    return () => {
      active = false;
    };
  }, []);

  const remember = useCallback((term: string) => {
    // Waits for the saved list, so a quick search does not replace it.
    void ready.current.then(() => {
      latest.current = addRecentSearch(latest.current, term);
      setTerms(latest.current);
      return writeJson(StorageKeys.recentSearches, latest.current);
    });
  }, []);

  const clear = useCallback(() => {
    latest.current = [];
    setTerms([]);
    void removeItem(StorageKeys.recentSearches);
  }, []);

  return { terms, remember, clear };
}
