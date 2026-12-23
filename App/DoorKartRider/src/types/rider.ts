/** What the rider API sends (Backend/docs/rider-app.md). Money is integer paise; times are ISO strings. */

export type Rider = { id: string; name: string; email: string };

export type RiderSession = {
  token: string;
  expiresAt: string;
  rider: Rider;
  /** What the server supports; see features/session/api-version.ts. */
  apiVersion: number;
};

export type TaskItem = { productName: string; packLabel: string | null; quantity: number };

/** Where and to whom: the same fields on a delivery and in a pickup's order. */
export type TaskPlace = {
  customerName: string;
  customerPhone: string;
  addressLine1: string;
  addressLine2: string | null;
  landmark: string | null;
  area: string;
  city: string;
  pincode: string;
  deliveryInstructions: string | null;
  /** The customer's map pin; both null without one. */
  latitude: number | null;
  longitude: number | null;
  /** The pin's pincode and the typed one differ. */
  pinPincodeMismatch: boolean;
};

export const DELIVERY_STATUSES = ['PLACED', 'CONFIRMED', 'PACKED', 'OUT_FOR_DELIVERY'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export type Delivery = TaskPlace & {
  id: string;
  orderNumber: string;
  orderStatus: DeliveryStatus;
  items: TaskItem[];
  totalPaise: number;
  amountDuePaise: number;
  cashRisk: boolean;
  /** Null from a server older than version 2, which the app only reads from. */
  attemptKey: string | null;
};

export type Pickup = {
  id: string;
  reference: string;
  /** RETURN_ONLY or RETURN_REFUND today. */
  kind: string;
  /** False while the shop has not chosen a day. */
  isScheduled: boolean;
  scheduledFor: string | null;
  slot: string | null;
  items: TaskItem[];
  order: TaskPlace & { orderNumber: string };
  refundAtDoorPaise: number;
  attemptKey: string | null;
};

export type Today = { cashInHandPaise: number; deliveries: Delivery[]; pickups: Pickup[] };

export type Page<T> = { items: T[]; page: number; totalPages: number; total: number };

export type LedgerEntry = {
  id: string;
  type: string;
  amountPaise: number;
  note: string | null;
  recordedByName: string | null;
  happenedAt: string;
  orderNumber: string | null;
  returnReference: string | null;
};

export type CashSummary = {
  openingPaise: number;
  collectedPaise: number;
  refundsPaidPaise: number;
  handedOverPaise: number;
  correctionsPaise: number;
  closingPaise: number;
};

export type HistoryEvent = {
  type: string;
  at: string;
  orderNumber: string;
  returnReference: string | null;
  customerName: string;
  area: string;
  cashPaise: number | null;
  reason: string | null;
  recordedBy: string;
};

export type History = { cash: CashSummary; events: Page<HistoryEvent> };

export type ShopContact = { phone: string | null; whatsapp: string | null };
