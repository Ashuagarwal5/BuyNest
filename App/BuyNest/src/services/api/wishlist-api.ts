import type { WishlistServer } from '@/features/wishlist/wishlist-sync';
import { apiRequest } from '@/services/api/client';
import { asArray, asObject, asString } from '@/services/api/parse';

const parseIds = (data: unknown) => asArray(asObject(data).productIds, asString);
const itemPath = (id: string) => `/account/wishlist/${encodeURIComponent(id)}`;

/** The signed-in customer's wishlist. Rejects with ROUTE_NOT_FOUND on a server from before it was kept there. */
export function accountWishlist(token: string): WishlistServer {
  const headers = { Authorization: `Bearer ${token}` };
  return {
    load: () => apiRequest('/account/wishlist', { headers, parse: parseIds }),
    merge: (productIds) => apiRequest('/account/wishlist/merge', { method: 'POST', headers, body: { productIds }, parse: parseIds }),
    save: (id) => apiRequest(itemPath(id), { method: 'PUT', headers, body: {}, parse: parseIds }),
    remove: (id) => apiRequest(itemPath(id), { method: 'DELETE', headers, parse: parseIds }),
  };
}
