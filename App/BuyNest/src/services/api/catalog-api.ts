import { apiRequest } from '@/services/api/client';
import {
  asArray,
  asBoolean,
  asInteger,
  asNullableInteger,
  asNullableString,
  asObject,
  asString,
} from '@/services/api/parse';
import type { Category, DeliveryChargeMode, Product, ProductPolicy } from '@/types/catalog';
import type { DeliveryArea } from '@/types/delivery';

/** The API's page-size ceiling; the app's lists are small enough to load in one page. */
const MAX_PAGE_SIZE = 50;
/** Products per page in the scrolling lists: enough to fill a screen, small enough to load quickly. */
const PAGE_SIZE = 20;

function parseCategory(value: unknown): Category {
  const dto = asObject(value);
  return {
    id: asString(dto.id),
    name: asString(dto.name),
    slug: asString(dto.slug),
    description: asNullableString(dto.description) ?? '',
    imageUrl: asNullableString(dto.imageUrl),
    displayOrder: asInteger(dto.displayOrder),
    // A server that predates subcategories sends no parentId: everything it sends is top-level.
    parentId: asNullableString(dto.parentId),
  };
}

/** A count a server that predates backorders does not send: missing stays undefined. */
const optionalCount = (value: unknown): number | undefined =>
  value === undefined ? undefined : Math.max(asInteger(value), 0);

/** A date-time string as epoch milliseconds; anything missing or unreadable is "no value". */
const optionalTime = (value: unknown): number | undefined => {
  if (typeof value !== 'string') return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : time;
};

/** The product's delivery and return terms; undefined from a server that predates them. */
function parsePolicy(value: unknown): ProductPolicy | undefined {
  if (value === undefined || value === null) return undefined;
  const policy = asObject(value);
  const delivery = asObject(policy.delivery);
  const mode: DeliveryChargeMode = delivery.mode === 'FREE' ? 'FREE' : delivery.mode === 'CUSTOM' ? 'CUSTOM' : 'DEFAULT';
  const charge = delivery.chargePaise === null || delivery.chargePaise === undefined ? undefined : asInteger(delivery.chargePaise);
  const returnDays = policy.returnDays === null || policy.returnDays === undefined ? undefined : asInteger(policy.returnDays);
  return {
    deliveryMode: mode === 'CUSTOM' && charge === undefined ? 'DEFAULT' : mode,
    deliveryCharge: mode === 'CUSTOM' ? charge : undefined,
    returnable: asBoolean(policy.returnable),
    returnDays: asBoolean(policy.returnable) ? returnDays : undefined,
    replaceDays: policy.replaceDays === null || policy.replaceDays === undefined ? undefined : asInteger(policy.replaceDays),
    openBox: policy.openBox === true,
  };
}

/** Nothing from an older server, and none for a product nobody has reviewed. */
function parseRating(value: unknown): Product['rating'] {
  if (value === null || value === undefined) return undefined;
  const { average, count } = asObject(value);
  return typeof average === 'number' && average >= 1 && average <= 5 && typeof count === 'number' && count > 0 ? { average, count } : undefined;
}

/** Converts the API's product shape into the app's, so screens do not depend on API field names. */
function parseProduct(value: unknown): Product {
  const dto = asObject(value);
  const category = asObject(dto.category);
  // A server that predates videos sends no mediaType, and everything it sends is a picture.
  const media = asArray(dto.images, (item) => {
    const entry = asObject(item);
    return { url: asString(entry.url), isVideo: entry.mediaType === 'VIDEO' };
  });
  return {
    id: asString(dto.id),
    name: asString(dto.name),
    slug: asString(dto.slug),
    description: asString(dto.description),
    categoryId: asString(category.id),
    categorySlug: asString(category.slug),
    categoryName: asString(category.name),
    images: media.filter((item) => !item.isVideo).map((item) => item.url),
    videos: media.filter((item) => item.isVideo).map((item) => item.url),
    kind: dto.kind === 'COMBO' ? 'COMBO' : 'STANDARD',
    variants: dto.variants === undefined ? [] : asArray(dto.variants, value => {const v=asObject(value);return {id:asString(v.id),label:asString(v.label),unitsPerPack:asInteger(v.unitsPerPack),mrp:asInteger(v.mrpPaise),sellingPrice:asInteger(v.sellingPricePaise),availableQuantity:asInteger(v.availableQuantity),readyQuantity:optionalCount(v.readyQuantity)};}),
    comboComponents: dto.comboComponents === undefined ? [] : asArray(dto.comboComponents, value => {const c=asObject(value);return {productId:asString(c.productId),productName:asString(c.productName),quantity:asInteger(c.quantity),availableQuantity:asInteger(c.availableQuantity)};}),
    mrp: asInteger(dto.mrpPaise),
    sellingPrice: asInteger(dto.sellingPricePaise),
    regularPrice: optionalCount(dto.regularPricePaise),
    saleEndsAt: optionalTime(dto.saleEndsAt),
    stockQuantity: Math.max(asInteger(dto.availableQuantity), 0),
    readyQuantity: optionalCount(dto.readyQuantity),
    // A server from before minimum quantities sends none: no minimum.
    minOrderQuantity: Math.max(optionalCount(dto.minOrderQuantity) ?? 1, 1),
    policy: parsePolicy(dto.policy),
    isFeatured: asBoolean(dto.isFeatured),
    isNew: asBoolean(dto.isNew),
    rating: parseRating(dto.rating),
  };
}

function parseDeliveryArea(value: unknown): DeliveryArea {
  const dto = asObject(value);
  return {
    id: asString(dto.id),
    name: asString(dto.name),
    pincode: asNullableString(dto.pincode) ?? undefined,
    deliveryCharge: asInteger(dto.deliveryChargePaise),
    minimumOrder: asNullableInteger(dto.minimumOrderPaise) ?? undefined,
    freeDeliveryThreshold: asNullableInteger(dto.freeDeliveryThresholdPaise) ?? undefined,
  };
}

export function fetchCategories(signal?: AbortSignal): Promise<Category[]> {
  return apiRequest('/categories', { signal, parse: (data) => asArray(data, parseCategory) });
}

export type ProductFilter = {
  categorySlug?: string;
  featured?: boolean;
  isNew?: boolean;
  /** Matches product names and descriptions. */
  search?: string;
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'name_asc';
  /** Selling price range in paise, both ends included. */
  minPricePaise?: number;
  maxPricePaise?: number;
  /** Only products that can be ordered right now. */
  inStock?: boolean;
};

function productQuery(filter: ProductFilter, page: number, limit: number): string {
  const query = new URLSearchParams({ limit: String(limit), page: String(page) });
  if (filter.categorySlug) {
    query.set('category', filter.categorySlug);
  }
  if (filter.search) {
    query.set('search', filter.search);
  }
  if (filter.featured) {
    query.set('featured', 'true');
  }
  if (filter.isNew) {
    query.set('new', 'true');
  }
  if (filter.sort && filter.sort !== 'newest') {
    query.set('sort', filter.sort);
  }
  if (filter.minPricePaise !== undefined) {
    query.set('minPrice', String(filter.minPricePaise));
  }
  if (filter.maxPricePaise !== undefined) {
    query.set('maxPrice', String(filter.maxPricePaise));
  }
  if (filter.inStock) {
    query.set('inStock', 'true');
  }
  return query.toString();
}

export function fetchProducts(filter: ProductFilter, signal?: AbortSignal): Promise<Product[]> {
  return apiRequest(`/products?${productQuery(filter, 1, MAX_PAGE_SIZE)}`, {
    signal,
    parse: (data) => asArray(asObject(data).items, parseProduct),
  });
}

/** What customers really bought most, best first. Empty until the shop has sold enough. */
export function fetchMostBought(signal?: AbortSignal): Promise<Product[]> {
  return apiRequest('/most-bought', {
    signal,
    parse: (data) => asArray(asObject(data).items, parseProduct),
  });
}

export type ProductPage = { items: Product[]; hasMore: boolean };

/** One page of a long list. The list screens ask for the next page as the customer scrolls. */
export function fetchProductPage(filter: ProductFilter, page: number, signal?: AbortSignal): Promise<ProductPage> {
  return apiRequest(`/products?${productQuery(filter, page, PAGE_SIZE)}`, {
    signal,
    parse: (data) => {
      const dto = asObject(data);
      const pagination = asObject(dto.pagination);
      return {
        items: asArray(dto.items, parseProduct),
        hasMore: asInteger(pagination.page) < asInteger(pagination.totalPages),
      };
    },
  });
}

/** Exactly these products, as they are now. Unknown or unavailable ids are left out. */
export async function fetchProductsByIds(ids: string[], signal?: AbortSignal): Promise<Product[]> {
  if (ids.length === 0) {
    return [];
  }
  // The server looks up one page at a time.
  if (ids.length > MAX_PAGE_SIZE) {
    const [first, rest] = await Promise.all([
      fetchProductsByIds(ids.slice(0, MAX_PAGE_SIZE), signal),
      fetchProductsByIds(ids.slice(MAX_PAGE_SIZE), signal),
    ]);
    return [...first, ...rest];
  }
  const query = new URLSearchParams({ ids: ids.join(','), limit: String(MAX_PAGE_SIZE) });
  return apiRequest(`/products?${query.toString()}`, {
    signal,
    parse: (data) => asArray(asObject(data).items, parseProduct),
  });
}

/** `identifier` is a product id or slug; the API accepts either. */
export function fetchProduct(identifier: string, signal?: AbortSignal): Promise<Product> {
  return apiRequest(`/products/${encodeURIComponent(identifier)}`, { signal, parse: parseProduct });
}

export function fetchDeliveryAreas(signal?: AbortSignal): Promise<DeliveryArea[]> {
  return apiRequest('/delivery-areas', {
    signal,
    parse: (data) => asArray(data, parseDeliveryArea),
  });
}

/** For troubleshooting the connection; resolves when the API and its database are up. */
export function checkApiHealth(signal?: AbortSignal): Promise<void> {
  return apiRequest('/health', {
    signal,
    unversioned: true,
    parse: (data) => {
      asString(asObject(data).status);
    },
  });
}

/** The shop's contact details and policy links, set in the admin panel under Settings. */
export type ShopInfo = {
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  address: string | null;
  hours: string | null;
  privacyPolicyUrl: string | null;
  termsUrl: string | null;
  /** Where the shop is, when the admin set it: the map pin picker opens there. */
  location: { latitude: number; longitude: number } | null;
  /** Whether customers can ask for a message when a sold-out product is back. */
  stockAlerts: boolean;
};

function parseLocation(value: unknown): ShopInfo['location'] {
  if (typeof value !== 'object' || value === null) return null;
  const { latitude, longitude } = value as Record<string, unknown>;
  return typeof latitude === 'number' && typeof longitude === 'number' ? { latitude, longitude } : null;
}

export function fetchShopInfo(signal?: AbortSignal): Promise<ShopInfo> {
  return apiRequest('/shop', {
    signal,
    parse: (data) => {
      const dto = asObject(data);
      return {
        phone: asNullableString(dto.phone),
        whatsapp: asNullableString(dto.whatsapp),
        email: asNullableString(dto.email),
        address: asNullableString(dto.address),
        hours: asNullableString(dto.hours),
        privacyPolicyUrl: asNullableString(dto.privacyPolicyUrl),
        termsUrl: asNullableString(dto.termsUrl),
        // Older servers send none.
        location: parseLocation(dto.location),
        stockAlerts: dto.stockAlerts === true,
      };
    },
  });
}
