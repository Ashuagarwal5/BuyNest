import { Router } from 'express';

import { sendSuccess } from '../../../lib/http.js';
import { idParamsSchema } from '../../../lib/params.js';
import { getAdmin, requireRole } from '../../../middleware/admin-auth.js';
import {
  changeOrderStatusBodySchema,
  deliveryAssistBodySchema,
  deliveryCodeBodySchema,
  goodsCheckBodySchema,
  listOrdersQuerySchema,
  recordPaymentBodySchema,
  correctionReasonBodySchema,
  locationCheckBodySchema,
  reopenDeliveryBodySchema,
} from './admin-orders.schemas.js';
import {
  changeOrderStatus,
  getOrderDetail,
  listOrderLocations,
  listOrders,
  recordPayment,
  reopenDeliveredOrder,
  undoCashCollection,
} from './admin-orders.service.js';
import { paymentParams, receivePaymentBody, refundAdvanceBody, reversePaymentBody } from '../payments/payments.schemas.js';
import { receivePayment, refundAdvance, reversePayment } from '../payments/payments.service.js';
import { assignBody, bulkAssignBody } from '../riders/riders.schemas.js';
import { assignOrders } from '../riders/riders.service.js';
import { recordLocationChecked } from '../../delivery/location-check.js';
import { assistDelivery, sendDeliveryCode, shopGuard, verifyDeliveryCode } from '../../delivery/delivery-verification.service.js';
import { recordGoodsCheck } from '../../delivery/goods-check.service.js';

export const adminOrdersRouter = Router();

adminOrdersRouter.get('/', async (req, res) => {
  sendSuccess(res, await listOrders(listOrdersQuerySchema.parse(req.query)));
});

adminOrdersRouter.get('/locations', async (_req, res) => {
  sendSuccess(res, await listOrderLocations());
});

/** Gives several orders to one rider (or takes them back), all or nothing. */
adminOrdersRouter.post('/assign-rider', async (req, res) => {
  const body = bulkAssignBody.parse(req.body);
  sendSuccess(res, await assignOrders(body.orderIds, body, getAdmin(res)));
});

adminOrdersRouter.get('/:id', async (req, res) => {
  const { id } = idParamsSchema.parse(req.params);
  sendSuccess(res, await getOrderDetail(id, getAdmin(res)));
});

adminOrdersRouter.patch('/:id/status', async (req, res) => {
  const { id } = idParamsSchema.parse(req.params);
  const body = changeOrderStatusBodySchema.parse(req.body);
  sendSuccess(res, await changeOrderStatus(id, body.status, body.note, getAdmin(res), { openBoxAccepted: body.openBoxAccepted, openBoxReason: body.openBoxReason, oldItemCollected: body.oldItemCollected }));
});

adminOrdersRouter.patch('/:id/payment', async (req, res) => {
  const { id } = idParamsSchema.parse(req.params);
  const body = recordPaymentBodySchema.parse(req.body);
  sendSuccess(res, await recordPayment(id, body.paymentStatus, body.note, getAdmin(res), body.collectedByRiderId));
});

/** Gives the order to a rider, moves it to another (with a reason), or takes it back (riderId null). */
adminOrdersRouter.post('/:id/rider', async (req, res) => {
  const { id } = idParamsSchema.parse(req.params);
  await assignOrders([id], assignBody.parse(req.body), getAdmin(res));
  sendSuccess(res, await getOrderDetail(id, getAdmin(res)));
});

/** Money received: an advance, part of the total, or the rest, by any method. Safe to retry with the same requestId. */
adminOrdersRouter.post('/:id/payments', async (req, res) => {
  const { id } = idParamsSchema.parse(req.params);
  await receivePayment(id, receivePaymentBody.parse(req.body), getAdmin(res));
  sendSuccess(res, await getOrderDetail(id, getAdmin(res)));
});

/** Hands an advance back before delivery, with a reason (needed before cancelling an order that holds money). */
adminOrdersRouter.post('/:id/payments/refund-advance', async (req, res) => {
  const { id } = idParamsSchema.parse(req.params);
  await refundAdvance(id, refundAdvanceBody.parse(req.body), getAdmin(res));
  sendSuccess(res, await getOrderDetail(id, getAdmin(res)));
});

/** Cancels one payment entry recorded by mistake. Super admin only; a reason is required. */
adminOrdersRouter.post('/:id/payments/:paymentId/reverse', requireRole('SUPER_ADMIN'), async (req, res) => {
  const { id, paymentId } = paymentParams.parse(req.params);
  await reversePayment(id, paymentId, reversePaymentBody.parse(req.body), getAdmin(res));
  sendSuccess(res, await getOrderDetail(id, getAdmin(res)));
});

/** Fixes cash marked collected by mistake. Super admin only; a reason is required. */
adminOrdersRouter.post('/:id/undo-collection', requireRole('SUPER_ADMIN'), async (req, res) => {
  const { id } = idParamsSchema.parse(req.params);
  const body = correctionReasonBodySchema.parse(req.body);
  sendSuccess(res, await undoCashCollection(id, body.reason, getAdmin(res)));
});

/**
 * Records that the order's address was confirmed by phone (an order in a radius area that came without a map pin).
 * Super admins, and staff with "Can check locations"; written to the audit log.
 */
adminOrdersRouter.post('/:id/location-check', async (req, res) => {
  const { id } = idParamsSchema.parse(req.params);
  const body = locationCheckBodySchema.parse(req.body);
  const admin = getAdmin(res);
  await recordLocationChecked(id, body, admin, req);
  sendSuccess(res, await getOrderDetail(id, getAdmin(res)));
});

/** Sends the customer their delivery code, for an order no rider has (the rider does it otherwise). Never answers with the code. */
adminOrdersRouter.post('/:id/delivery-code', async (req, res) => {
  const { id } = idParamsSchema.parse(req.params);
  await sendDeliveryCode(id, (_tx, order) => shopGuard(order));
  sendSuccess(res, await getOrderDetail(id, getAdmin(res)));
});

/** Checks the code the customer read out, for an order no rider has. */
adminOrdersRouter.post('/:id/delivery-code/verify', async (req, res) => {
  const { id } = idParamsSchema.parse(req.params);
  const { code } = deliveryCodeBodySchema.parse(req.body);
  await verifyDeliveryCode(id, code, getAdmin(res), (_tx, order) => shopGuard(order));
  sendSuccess(res, await getOrderDetail(id, getAdmin(res)));
});

/**
 * Confirms the delivery with the customer by phone instead of the code. Super admins, and staff with "Can verify
 * deliveries"; written to the audit log.
 */
adminOrdersRouter.post('/:id/delivery-assist', async (req, res) => {
  const { id } = idParamsSchema.parse(req.params);
  const { reason, note } = deliveryAssistBodySchema.parse(req.body);
  await assistDelivery(id, { reason, note }, getAdmin(res), req);
  sendSuccess(res, await getOrderDetail(id, getAdmin(res)));
});

/** Records what came back after a customer refused open-box goods, and whether the order goes on. */
adminOrdersRouter.post('/:id/goods-check', async (req, res) => {
  const { id } = idParamsSchema.parse(req.params);
  await recordGoodsCheck(id, goodsCheckBodySchema.parse(req.body), getAdmin(res), req);
  sendSuccess(res, await getOrderDetail(id, getAdmin(res)));
});

/** Fixes an order marked delivered by mistake. Super admin only; a reason is required. */
adminOrdersRouter.post('/:id/reopen-delivery', requireRole('SUPER_ADMIN'), async (req, res) => {
  const { id } = idParamsSchema.parse(req.params);
  const body = reopenDeliveryBodySchema.parse(req.body);
  sendSuccess(res, await reopenDeliveredOrder(id, body.reason, getAdmin(res), body.goodsReturned ?? true));
});
