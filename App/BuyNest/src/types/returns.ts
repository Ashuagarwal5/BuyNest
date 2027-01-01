/** Return requests, as the app receives them from the server. Money is in paise. */

export type ReturnReason = 'DAMAGED' | 'WRONG_ITEM' | 'NOT_AS_DESCRIBED' | 'NO_LONGER_NEEDED' | 'OTHER';

export type ReturnStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'COMPLETED' | 'WITHDRAWN';

/** Where the returned goods are. NOT_NEEDED: a refund the shop gave without taking anything back. */
export type ReturnGoodsStage = 'NOT_NEEDED' | 'WAITING' | 'PICKUP_SCHEDULED' | 'PICKED_UP' | 'RECEIVED';

/** Why a new request cannot be sent for an order right now. */
export type ReturnBlockedReason = 'RETURNS_OFF' | 'NOT_DELIVERED' | 'NOT_PAID' | 'WINDOW_CLOSED' | 'RETURN_OPEN' | 'NOTHING_RETURNABLE';

export type ReturnKind = 'RETURN_ONLY' | 'REFUND_ONLY' | 'RETURN_REFUND';

/** SHOP: the shop opened the case for the customer. */
export type ReturnRequester = 'SHOP' | 'CUSTOMER';

/** When a cash refund is handed back: at the door during pickup, or after the shop checks the items. */
export type ReturnRefundTiming = 'AT_PICKUP' | 'AFTER_INSPECTION';

/** One line of the order and how much of it can still be returned from the app. */
export type ReturnableItem = {
  orderItemId: string;
  productName: string;
  packLabel: string | null;
  productImage: string | null;
  unitPrice: number;
  purchasedQuantity: number;
  alreadyReturnedQuantity: number;
  /** The product's setting when it was bought. */
  isReturnable: boolean;
  returnableQuantity: number;
  /** The last shop day (YYYY-MM-DD) this item can be returned; each item keeps the days it was bought with. */
  lastDay?: string;
};

export type ReturnEligibility = {
  canRequest: boolean;
  blockedReason: ReturnBlockedReason | null;
  /** Why not, in words written for the customer. */
  message: string | null;
  windowDays: number;
  /** The last shop day (YYYY-MM-DD) a request can be sent. */
  lastDay: string | null;
  items: ReturnableItem[];
};

/** A return case as the customer may see it: no staff names, notes, receipts or rider details. */
export type CustomerReturn = {
  id: string;
  reference: string;
  status: ReturnStatus;
  kind: ReturnKind;
  requestedBy: ReturnRequester;
  reason: ReturnReason | null;
  details: string | null;
  requestedAmount: number;
  approvedAmount: number | null;
  refundTiming: ReturnRefundTiming | null;
  refundPaid: number | null;
  refundPaidAt: string | null;
  goodsStage: ReturnGoodsStage;
  /** Shop day (YYYY-MM-DD) of the planned pickup. */
  pickupDate: string | null;
  pickupSlot: string | null;
  pickedUpAt: string | null;
  receivedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  withdrawnAt: string | null;
  completedAt: string | null;
  items: { orderItemId: string; productName: string; packLabel: string | null; quantity: number; receivedQuantity: number | null }[];
  canWithdraw: boolean;
};

export type OrderReturns = { orderNumber: string; eligibility: ReturnEligibility; cases: CustomerReturn[] };

export type RefundQuote = { items: number; delivery: number; refund: number; limitedByPaid: boolean };

/** What can be wrong with an item to replace. A change of mind is a return. */
export type FaultReason = 'DAMAGED' | 'DEFECTIVE' | 'WRONG_ITEM' | 'MISSING_PARTS' | 'OTHER';

/** Why a line cannot be replaced from the app. */
export type ReplacementBlock = 'NOT_REPLACEABLE' | 'NONE_LEFT' | 'LIMIT_REACHED' | 'WINDOW_CLOSED';

/** Where a replacement stands for the customer, as worked out by the server. */
export type ReplacementStage =
  | 'REQUESTED' | 'WITHDRAWN' | 'REJECTED' | 'WAITING_FOR_STOCK' | 'COLLECTING' | 'CHECKING' | 'PREPARING' | 'ON_THE_WAY' | 'NOT_DELIVERED' | 'REPLACED';

/** One line of the order, or of a replacement received for it, and how much of it can be replaced from the app. */
export type ReplaceableItem = {
  orderItemId: string;
  productName: string;
  packLabel: string | null;
  purchasedQuantity: number;
  replaceableQuantity: number;
  blocked: ReplacementBlock | null;
  /** Last shop day (YYYY-MM-DD) to ask for a replacement. */
  lastDay: string | null;
  isReplacement: boolean;
  /** How to get money back instead: a return from the app now, or a call to the shop. */
  refundBy: 'RETURN' | 'CALL_SHOP';
};

/** A replacement as the customer may see it. One that became a refund is a CustomerReturn instead. */
export type Replacement = {
  id: string;
  reference: string;
  /** UNKNOWN: a stage from a newer server. */
  stage: ReplacementStage | 'UNKNOWN';
  requestedBy: ReturnRequester;
  reason: FaultReason | null;
  /** The faulty item is still with the customer and is collected when the good one is handed over. */
  swapsAtDoor: boolean;
  /** Shop day (YYYY-MM-DD) of a planned pickup of the faulty item. */
  pickupDate: string | null;
  pickupSlot: string | null;
  /** The Rs 0 order that brings the good item, once the shop agreed. */
  orderNumber: string | null;
  /** A refund the shop offers instead, while it can be accepted. */
  refundOffer: number | null;
  rejectionReason: string | null;
  createdAt: string;
  items: { orderItemId: string; productName: string; packLabel: string | null; quantity: number }[];
  canWithdraw: boolean;
};

export type OrderReplacements = {
  orderNumber: string;
  canRequest: boolean;
  blockedReason: string | null;
  message: string | null;
  items: ReplaceableItem[];
  cases: Replacement[];
};

export type ReplacementRequestBody = {
  clientRequestId: string;
  items: { orderItemId: string; quantity: number }[];
  reason: FaultReason;
  details?: string;
};

/** What the app sends: items and a reason, never an amount. */
export type ReturnRequestBody = {
  clientRequestId: string;
  items: { orderItemId: string; quantity: number }[];
  reason: ReturnReason;
  details?: string;
};
