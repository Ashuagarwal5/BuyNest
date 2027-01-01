export type Category = {
  id: string;
  name: string;
  slug: string;
  description: string;
  imageUrl: string | null;
  displayOrder: number;
  /** Null for a top-level category; a subcategory points at its parent, at any depth. */
  parentId: string | null;
};

export type DeliveryChargeMode = 'DEFAULT' | 'FREE' | 'CUSTOM';

export type ProductPolicy = {
  deliveryMode: DeliveryChargeMode;
  /** CUSTOM only: the item's own delivery charge, in paise. */
  deliveryCharge?: number;
  returnable: boolean;
  /** Days after delivery a return can be asked for; undefined when not returnable. */
  returnDays?: number;
  /** Days after delivery a faulty one can be replaced; undefined when the shop does not take such requests. */
  replaceDays?: number;
  /** The customer may look at it at the door before accepting it. Missing from older servers and saved carts. */
  openBox?: boolean;
};

/**
 * A product as last received from the server. Money is integer paise (₹199 = 19900).
 * Prices and stock here are for display; the server recalculates both when an order is placed.
 */
export type Product = {
  kind?: 'STANDARD' | 'COMBO';
  variantId?: string;
  packLabel?: string;
  baseName?: string;
  unitsPerPack?: number;
  physicalStockQuantity?: number;
  variants?: {id:string;label:string;unitsPerPack:number;mrp:number;sellingPrice:number;availableQuantity:number;readyQuantity?:number}[];
  comboComponents?: {productId:string;productName:string;quantity:number;availableQuantity:number}[];
  id: string;
  name: string;
  slug: string;
  description: string;
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  /** Picture addresses, first one is the primary image. May be a path such as /uploads/… (see resolveMediaUrl). */
  images: string[];
  /** Video addresses. Missing in carts saved by older versions of the app. */
  videos?: string[];
  mrp: number;
  /** What the customer pays now: the sale price while a timed sale runs. */
  sellingPrice: number;
  /** The price without the sale. Missing from older servers and saved carts. */
  regularPrice?: number;
  /** When a running sale ends, as epoch milliseconds. Only set while a sale is running. */
  saleEndsAt?: number;
  /** Units a customer can order right now (stock minus units held by other orders). */
  stockQuantity: number;
  /**
   * Units that can be delivered from stock now. Lower than stockQuantity only when the shop
   * takes backorders: the rest are delivered after a restock. Missing in older saved carts.
   */
  readyQuantity?: number;
  /**
   * The fewest pieces one order may contain, counted across all lines of this product (packs by the pieces
   * inside them; combos in combo units). Missing from older servers and saved carts, which means 1.
   */
  minOrderQuantity?: number;
  /**
   * What the shop promises for this product today: its part in the delivery charge, and returns. Each order keeps its
   * own copy at purchase. Missing from older servers and saved carts: the area's charge and no return days shown.
   */
  policy?: ProductPolicy;
  isFeatured: boolean;
  isNew: boolean;
  /** From published reviews, 1 to 5. Missing when there are none. */
  rating?: { average: number; count: number };
};
