import type { StockAlerts } from '@/features/stock-alerts/stock-alerts-state';
import { apiRequest } from '@/services/api/client';
import { asArray, asBoolean, asInteger, asObject, asString } from '@/services/api/parse';

const headers = (token: string) => ({ Authorization: `Bearer ${token}` });
const itemPath = (productId: string) => `/account/stock-alerts/${encodeURIComponent(productId)}`;

function parseStockAlerts(data: unknown): StockAlerts {
  const dto = asObject(data);
  return {
    enabled: asBoolean(dto.enabled),
    byEmail: asBoolean(dto.byEmail),
    days: asInteger(dto.days),
    productIds: asArray(dto.productIds, asString),
  };
}

export const fetchStockAlerts = (token: string, signal?: AbortSignal) =>
  apiRequest('/account/stock-alerts', { headers: headers(token), signal, parse: parseStockAlerts });

/** Asks for one message when the product can be ordered again. Resolves with the whole list. */
export const askForStockAlert = (token: string, productId: string) =>
  apiRequest(itemPath(productId), { method: 'PUT', headers: headers(token), body: {}, parse: parseStockAlerts });

export const removeStockAlert = (token: string, productId: string) =>
  apiRequest(itemPath(productId), { method: 'DELETE', headers: headers(token), parse: parseStockAlerts });
