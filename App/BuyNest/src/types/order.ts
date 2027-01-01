export type OrderStatus =
  | 'PLACED'
  | 'CONFIRMED'
  | 'PACKED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'DELIVERY_FAILED';

export type PaymentStatus = 'PENDING' | 'COLLECTED' | 'REFUNDED';

/** Only Cash on Delivery exists today; online methods get added to this union later. */
export type PaymentMethod = 'COD';

export type OrderAddress = {
  addressLine1: string;
  addressLine2: string | null;
  landmark: string | null;
  /** Name of the delivery area at the time of ordering. */
  area: string;
  city: string;
  pincode: string;
};

/** Snapshot of the product at purchase time, as recorded by the server. */
export type OrderItem = {
  id?: string;
  variantId?: string | null;
  packLabel?: string | null;
  components?: {productName:string;unitsPerPack:number}[];
  productId: string;
  productName: string;
  productImage: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  /** The return terms this line was bought with; missing on lines (and servers) from before they were kept. */
  isReturnable?: boolean;
  returnWindowDays?: number;
  /** The customer may look at this item at the door before accepting it. Missing from older servers. */
  openBox?: boolean;
};

export type OrderStatusEvent = {
  status: OrderStatus;
  note: string | null;
  /** ISO 8601 timestamp. */
  createdAt: string;
};

/**
 * An order as the server reports it. The app never builds or edits one of these itself;
 * it only remembers how to fetch it (see TrackedOrder). All money values are integer paise.
 */
export type Order = {
  orderNumber: string;
  /** For a Rs 0 replacement of a faulty item: the order it was bought with, where the replacement is followed. */
  replacementFor?: string | null;
  customerName: string;
  customerPhone: string;
  deliveryAddress: OrderAddress;
  items: OrderItem[];
  subtotal: number;
  deliveryCharge: number;
  discount: number;
  /** The coupon the discount came from, if any. */
  couponCode?: string | null;
  grandTotal: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  /** Out for delivery, and the person at the door asks for a code. The code itself is never part of an order. */
  usesDeliveryCode?: boolean;
  statusHistory: OrderStatusEvent[];
  /** Who cancelled it, when it is cancelled: the customer, or the shop (which includes turning it down). */
  cancelledBy: 'CUSTOMER' | 'SHOP' | null;
  /** ISO 8601 timestamp. */
  createdAt: string;
};

/**
 * What the device keeps for each order it placed: enough to ask the server for it.
 * The tracking token is a secret. It is never shown, logged or put in a URL.
 */
export type TrackedOrder = {
  orderNumber: string;
  trackingToken: string;
  /** ISO 8601 timestamp, used to list newest first before details have loaded. */
  createdAt: string;
};

/**
 * Everything the app may send when placing an order. There is deliberately no price,
 * total, delivery charge or stock field: the server works all of those out itself and
 * rejects requests that try to supply them.
 */
export type CreateOrderRequest = {
  clientRequestId: string;
  customer: { fullName: string; mobile: string };
  address: {
    addressLine1: string;
    addressLine2: string;
    landmark: string;
    city: string;
    pincode: string;
    state?: string;
    deliveryInstructions?: string;
    /** The map pin, both or neither, and the pincode the phone read for it when it could. */
    latitude?: number;
    longitude?: number;
    pinPincode?: string;
  };
  /** Only from older app versions, which picked an area. The server now finds it from the address. */
  deliveryAreaId?: string;
  items: { productId: string; variantId?: string; quantity: number }[];
  paymentMethod: PaymentMethod;
  /** A coupon the shop has confirmed for this cart. If it stopped working, the order is refused (COUPON_NOT_VALID). */
  couponCode?: string;
  /** The total shown at checkout. The server refuses the order if its own total differs. */
  expectedTotalPaise?: number;
};
