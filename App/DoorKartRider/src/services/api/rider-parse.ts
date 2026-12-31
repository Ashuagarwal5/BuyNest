/**
 * Turns the rider API's answers into the app's types. Fields added after version 2 are optional here: a missing one
 * counts as "none" or "no", so the app also works with a server from before it.
 * Relative imports only: the backend's tests run these against the real answers.
 */
import type { LookupAnswer } from '../../features/operations/operation-model';
import type { ActionAnswer, ReportAnswer } from '../../features/operations/operation-sender';
import { apiVersionOf } from '../../features/session/api-version';
import {
  type CashSummary, CODE_RULES, CODE_STATES, DELIVERY_STATUSES, type Delivery, type History, type HistoryEvent, type LedgerEntry, type Page,
  type Pickup, type Replacement, type Rider, type RiderSession, type ShopContact, type TaskItem, type TaskPlace, type Today, type Verification,
} from '../../types/rider';
import {
  asArray, asBoolean, asInteger, asIsoTime, asNullableInteger, asNullableIsoTime, asNullableString, asObject, asOneOf, asString, type JsonObject,
} from './parse';

const optionalBoolean = (value: unknown): boolean => (value === undefined || value === null ? false : asBoolean(value));

/** Both halves or no pin: half a pin would send the rider somewhere wrong. */
function parsePin({ latitude, longitude }: JsonObject): { latitude: number | null; longitude: number | null } {
  const isPin = typeof latitude === 'number' && typeof longitude === 'number'
    && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  return isPin ? { latitude, longitude } : { latitude: null, longitude: null };
}

function parsePlace(dto: JsonObject): TaskPlace {
  return {
    customerName: asString(dto.customerName),
    customerPhone: asString(dto.customerPhone),
    addressLine1: asString(dto.addressLine1),
    addressLine2: asNullableString(dto.addressLine2),
    landmark: asNullableString(dto.landmark),
    area: asString(dto.area),
    city: asString(dto.city),
    pincode: asString(dto.pincode),
    deliveryInstructions: asNullableString(dto.deliveryInstructions),
    ...parsePin(dto),
    pinPincodeMismatch: optionalBoolean(dto.pinPincodeMismatch),
  };
}

function parseItem(value: unknown): TaskItem {
  const dto = asObject(value);
  return {
    productName: asString(dto.productName), packLabel: asNullableString(dto.packLabel), quantity: asInteger(dto.quantity), openBox: optionalBoolean(dto.openBox),
  };
}

function parseVerification(value: unknown): Verification | null {
  if (value === null || value === undefined) return null;
  const dto = asObject(value);
  return {
    rule: asOneOf(dto.rule, CODE_RULES),
    state: asOneOf(dto.state, CODE_STATES),
    canSend: asBoolean(dto.canSend),
    verifiedBy: asNullableString(dto.verifiedBy),
    expiresAt: asNullableIsoTime(dto.expiresAt),
    triesLeft: asNullableInteger(dto.triesLeft),
    emailStatus: asNullableString(dto.emailStatus),
  };
}

function parseReplacement(value: unknown): Replacement | null {
  if (value === null || value === undefined) return null;
  const dto = asObject(value);
  return { originalOrderNumber: asString(dto.originalOrderNumber), collect: asArray(dto.collect, parseItem) };
}

function parseDelivery(value: unknown): Delivery {
  const dto = asObject(value);
  return {
    ...parsePlace(dto),
    id: asString(dto.id),
    orderNumber: asString(dto.orderNumber),
    orderStatus: asOneOf(dto.orderStatus, DELIVERY_STATUSES),
    items: asArray(dto.items, parseItem),
    totalPaise: asInteger(dto.totalPaise),
    amountDuePaise: asInteger(dto.amountDuePaise),
    cashRisk: optionalBoolean(dto.cashRisk),
    attemptKey: asNullableString(dto.attemptKey),
    verification: parseVerification(dto.verification),
    replacement: parseReplacement(dto.replacement),
  };
}

function parsePickup(value: unknown): Pickup {
  const dto = asObject(value);
  const order = asObject(dto.order);
  const scheduledFor = asNullableIsoTime(dto.pickupScheduledFor);
  return {
    id: asString(dto.id),
    reference: asString(dto.reference),
    kind: asString(dto.kind),
    isScheduled: asString(dto.goodsStage) === 'PICKUP_SCHEDULED' && scheduledFor !== null,
    scheduledFor,
    slot: asNullableString(dto.pickupSlot),
    items: asArray(dto.items, parseItem),
    order: { ...parsePlace(order), orderNumber: asString(order.orderNumber) },
    refundAtDoorPaise: asInteger(dto.refundAtDoorPaise),
    attemptKey: asNullableString(dto.attemptKey),
  };
}

export function parseToday(data: unknown): Today {
  const dto = asObject(data);
  return {
    cashInHandPaise: asInteger(dto.cashInHandPaise),
    deliveries: asArray(dto.deliveries, parseDelivery),
    pickups: asArray(dto.pickups, parsePickup),
  };
}

function parseRider(value: unknown): Rider {
  const dto = asObject(value);
  return { id: asString(dto.id), name: asString(dto.name), email: asString(dto.email) };
}

export function parseSignIn(data: unknown): RiderSession {
  const dto = asObject(data);
  return { token: asString(dto.token), expiresAt: asIsoTime(dto.expiresAt), rider: parseRider(dto.rider), apiVersion: apiVersionOf(dto.api) };
}

export function parseMe(data: unknown): Pick<RiderSession, 'rider' | 'apiVersion'> {
  const dto = asObject(data);
  return { rider: parseRider(dto.rider), apiVersion: apiVersionOf(dto.api) };
}

export function parseCash(data: unknown): number {
  return asInteger(asObject(data).cashInHandPaise);
}

function parsePage<T>(value: unknown, parseRow: (row: unknown) => T): Page<T> {
  const dto = asObject(value);
  const pagination = asObject(dto.pagination);
  return {
    items: asArray(dto.items, parseRow),
    page: asInteger(pagination.page),
    totalPages: asInteger(pagination.totalPages),
    total: asInteger(pagination.total),
  };
}

function parseLedgerEntry(value: unknown): LedgerEntry {
  const dto = asObject(value);
  return {
    id: asString(dto.id),
    type: asString(dto.type),
    amountPaise: asInteger(dto.amountPaise),
    note: asNullableString(dto.note),
    recordedByName: asNullableString(dto.recordedByName),
    happenedAt: asIsoTime(dto.happenedAt),
    orderNumber: dto.order === null || dto.order === undefined ? null : asString(asObject(dto.order).orderNumber),
    returnReference: asNullableString(dto.returnReference),
  };
}

export const parseLedger = (data: unknown): Page<LedgerEntry> => parsePage(data, parseLedgerEntry);

function parseCashSummary(value: unknown): CashSummary {
  const dto = asObject(value);
  return {
    openingPaise: asInteger(dto.openingPaise),
    collectedPaise: asInteger(dto.collectedPaise),
    refundsPaidPaise: asInteger(dto.refundsPaidPaise),
    handedOverPaise: asInteger(dto.handedOverPaise),
    correctionsPaise: asInteger(dto.correctionsPaise),
    closingPaise: asInteger(dto.closingPaise),
  };
}

function parseHistoryEvent(value: unknown): HistoryEvent {
  const dto = asObject(value);
  return {
    type: asString(dto.type),
    at: asIsoTime(dto.at),
    orderNumber: asString(dto.orderNumber),
    returnReference: asNullableString(dto.returnReference),
    customerName: asString(dto.customerName),
    area: asString(dto.area),
    cashPaise: asNullableInteger(dto.cashPaise),
    reason: asNullableString(dto.reason),
    recordedBy: asString(dto.recordedBy),
    oldItemCollected: optionalBoolean(dto.oldItemCollected),
  };
}

export function parseHistory(data: unknown): History {
  const dto = asObject(data);
  return { cash: parseCashSummary(dto.cash), events: parsePage(dto.events, parseHistoryEvent) };
}

/** An action's answer: what the task and the rider's cash look like now, for refreshing them. */
export function parseActionAnswer(data: unknown): ActionAnswer {
  const dto = asObject(data);
  asOneOf(dto.result, ['APPLIED', 'REPLAYED']);
  return {
    attemptKey: asNullableString(dto.attemptKey),
    orderStatus: dto.order === null || dto.order === undefined ? null : asString(asObject(dto.order).orderStatus),
    verification: parseVerification(dto.verification),
    cashInHandPaise: asInteger(dto.cashInHandPaise),
  };
}

/** The answer to sending, checking or looking up a delivery code. */
export const parseCodeAnswer = (data: unknown): Verification | null => parseVerification(asObject(data).verification);

export function parseLookup(data: unknown): LookupAnswer {
  const dto = asObject(data);
  const applied = dto.applied === null ? null : asObject(dto.applied);
  const report = dto.report === null ? null : asObject(dto.report);
  const settlement = dto.settlement === null ? null : asObject(dto.settlement);
  return {
    applied: applied && { action: asString(applied.action), taskId: asString(applied.taskId) },
    report: report && { reportedAt: asIsoTime(report.reportedAt) },
    settlement: settlement && {
      action: asString(settlement.action),
      taskId: asString(settlement.taskId),
      resolution: asString(settlement.resolution),
      recordedAmountPaise: asNullableInteger(settlement.recordedAmountPaise),
      settledByName: asString(settlement.settledByName),
      settledAt: asIsoTime(settlement.settledAt),
    },
  };
}

export const parseReport = (data: unknown): ReportAnswer => ({ ...parseLookup(data), result: asString(asObject(data).result) });

export function parseShop(data: unknown): ShopContact {
  const dto = asObject(data);
  return { phone: asNullableString(dto.phone), whatsapp: asNullableString(dto.whatsapp) };
}
