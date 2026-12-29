export const MAX_RECENT_SEARCHES = 6;

/** What is stored on the phone, keeping only what this version understands. */
export function parseRecentSearches(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((term): term is string => typeof term === 'string' && term.trim() !== '').slice(0, MAX_RECENT_SEARCHES);
}

/** Puts a search first, without repeating one that differs only in capitals. */
export function addRecentSearch(terms: readonly string[], term: string): string[] {
  const added = term.trim();
  if (added === '') return [...terms];
  return [added, ...terms.filter((item) => item.toLowerCase() !== added.toLowerCase())].slice(0, MAX_RECENT_SEARCHES);
}
