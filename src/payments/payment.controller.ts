import { Request, Response } from "express";
import { Booking } from "../bookings/booking.model";
import {
  BookingStatus,
  OPEN_HOLD_STATUSES,
  PaymentStatus as BookingPaymentStatus,
} from "../bookings/booking.types";
import {
  razorpayCheckoutSignature,
  razorpayWebhookSignature,
  signaturesMatch,
} from "../integrations/razorpay/signature";
import { createPaymentOrder } from "./payment.service";
import { Payment } from "./payment.model";
import { PaymentMethod, PaymentStatus } from "./payment.types";
import { PaymentWebhookEvent, WebhookStatus } from "./payment-webhook.model";
import { z } from "zod";
import { PaymentRefund, PaymentCommission } from "./payment-admin.model";
import { listPlatformPayments, listPaymentRefunds, refreshPaymentRefundStatus } from "./payment-admin.service";
import { getPlatformSettings } from "../modules/platform/platform.service";
import { recordAuditEvent } from "../audit/audit.service";
import { Types } from "mongoose";
import razorpay from "../integrations/razorpay/razorpay.client";
import { notifyUser } from "../notifications/notification.service";
import { redeemCouponForBooking } from "../customer/customer.service";
import { Op } from "sequelize";
import { confirmBookingPayment } from "../bookings/booking.service";
import { PaymentReconciliation } from "./payment-reconciliation.model";

const paymentListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.nativeEnum(PaymentStatus).optional(),
  q: z.string().trim().max(120).optional(),
});

async function recordCommission(payment: Payment) {
  const settings = await getPlatformSettings();
  const amountPaise = Math.round(Number(payment.amount) * 100);
  const commissionRateBps = settings?.commissionRateBps ?? 0;
  await PaymentCommission.updateOne(
    { paymentId: payment.id },
    {
      $setOnInsert: {
        paymentId: payment.id,
        bookingId: payment.bookingId,
        amountPaise,
        commissionRateBps,
        commissionPaise: Math.floor((amountPaise * commissionRateBps) / 10000),
      },
    },
    { upsert: true },
  );
}

export const listPlatformPaymentsController = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const query = paymentListSchema.parse(req.query);
    const organizationId =
      req.user.role === "super_admin" ? undefined : req.user.organizationId;
    if (req.user.role !== "super_admin" && !organizationId) {
      return res.status(403).json({ success: false, message: "Organization access required" });
    }
    return res.status(200).json({
      success: true,
      ...(await listPlatformPayments({ ...query, organizationId })),
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not load payments",
    });
  }
};

export const listPaymentRefundsController = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const payment = await Payment.findByPk(String(req.params.paymentId));
    if (!payment) return res.status(404).json({ success: false, message: "Payment not found" });
    if (req.user.role !== "super_admin") {
      if (!req.user.organizationId) return res.status(403).json({ success: false, message: "Organization access required" });
      const booking = await Booking.findOne({
        _id: payment.bookingId,
        organizationId: req.user.organizationId,
      }).select("_id");
      if (!booking) return res.status(404).json({ success: false, message: "Payment not found" });
    }
    return res.status(200).json({ success: true, data: await listPaymentRefunds(payment.id) });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not load refunds",
    });
  }
};

export const refundPaymentController = async (req: Request, res: Response) => {
  let reservation: InstanceType<typeof PaymentRefund> | null = null;
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const paymentId = String(req.params.paymentId);
    const idempotencyKey = req.header("Idempotency-Key");
    if (!idempotencyKey || idempotencyKey.length > 120) {
      return res.status(400).json({ success: false, message: "A valid Idempotency-Key header is required" });
    }
    const input = z.object({
      amount: z.number().positive().optional(),
      reason: z.string().trim().min(5).max(1000),
    }).strict().parse(req.body);
    const payment = await Payment.findByPk(paymentId);
    if (!payment) return res.status(404).json({ success: false, message: "Payment not found" });
    if (payment.status !== PaymentStatus.SUCCESS || !payment.razorpayPaymentId) {
      return res.status(409).json({ success: false, message: "Only successful payments can be refunded" });
    }
    const existing = await PaymentRefund.findOne({ idempotencyKey });
    if (existing) {
      if (existing.status === "processed") return res.status(200).json({ success: true, data: existing });
      return res.status(409).json({ success: false, message: "This refund request is already in progress or failed" });
    }
    if (await PaymentRefund.exists({ paymentId, status: "pending" })) {
      return res.status(409).json({ success: false, message: "Another refund is already in progress" });
    }
    const paymentAmountPaise = Math.round(Number(payment.amount) * 100);
    const previousRefunds = await PaymentRefund.find({ paymentId, status: { $in: ["processed", "pending"] } }).lean();
    const refundedPaise = previousRefunds.reduce((sum, refund) => sum + refund.amountPaise, 0);
    const amountPaise = input.amount === undefined
      ? paymentAmountPaise - refundedPaise
      : Math.round(input.amount * 100);
    if (amountPaise < 1 || amountPaise > paymentAmountPaise - refundedPaise) {
      return res.status(400).json({ success: false, message: "Refund amount exceeds the remaining payment amount" });
    }
    reservation = await PaymentRefund.create({
      paymentId,
      bookingId: payment.bookingId,
      razorpayPaymentId: payment.razorpayPaymentId,
      amountPaise,
      reason: input.reason,
      idempotencyKey,
      actorId: req.user.id,
      status: "pending",
    });
    const refund = await razorpay.payments.refund(payment.razorpayPaymentId, {
      amount: amountPaise,
      receipt: idempotencyKey,
      notes: { reason: input.reason, actorId: req.user.id },
    });
    reservation.razorpayRefundId = refund.id;
    reservation.status = refund.status === "processed" ? "processed" : refund.status === "failed" ? "failed" : "pending";
    await reservation.save();
    await refreshPaymentRefundStatus(paymentId);
    await recordAuditEvent({
      actor: req.user,
      action: "payment.refund_requested",
      targetType: "payment",
      targetId: paymentId,
      reason: input.reason,
      metadata: { refundId: refund.id, amountPaise },
      requestId: req.header("x-request-id"),
      ipAddress: req.ip,
    });
    return res.status(201).json({ success: true, data: reservation });
  } catch (error) {
    if (reservation && reservation.status === "pending") {
      reservation.status = "failed";
      await reservation.save();
    }
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Refund could not be completed",
    });
  }
};

export const listMyPaymentsController = async (req: Request, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const bookings = await Booking.find({ userId: req.user.id }).select("_id bookingNumber").lean();
    const bookingIds = bookings.map((row) => row._id.toString());
    const bookingNumbers = new Map(bookings.map((row) => [row._id.toString(), row.bookingNumber]));
    const { rows, count } = await Payment.findAndCountAll({
      where: { bookingId: { [Op.in]: bookingIds } },
      order: [["createdAt", "DESC"]],
      offset: (page - 1) * limit,
      limit,
    });
    return res.status(200).json({
      success: true,
      data: rows.map((row) => ({
        ...row.toJSON(),
        bookingNumber: bookingNumbers.get(row.bookingId),
      })),
      pagination: {
        page,
        limit,
        total: count,
        pages: Math.max(1, Math.ceil(count / limit)),
      },
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not load payments",
    });
  }
};

export const createPayment = async (req: Request, res: Response): Promise<void> => {
  try {
    const bookingId = String(req.body?.bookingId ?? "");
    if (!bookingId) {
      res.status(400).json({ success: false, message: "bookingId is required" });
      return;
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      res.status(404).json({ success: false, message: "Booking not found" });
      return;
    }

    if (req.user && booking.userId.toString() !== req.user.id) {
      res.status(403).json({ success: false, message: "Forbidden" });
      return;
    }

    if (booking.expiresAt.getTime() <= Date.now()) {
      res.status(400).json({ success: false, message: "Booking hold has expired" });
      return;
    }

    if (!OPEN_HOLD_STATUSES.includes(booking.status)) {
      res.status(400).json({ success: false, message: "Booking is not awaiting payment" });
      return;
    }

    const methodRaw = String(req.body?.paymentMethod ?? req.body?.method ?? "").toLowerCase();
    const allowed = Object.values(PaymentMethod) as string[];
    const paymentMethod = allowed.includes(methodRaw)
      ? (methodRaw as PaymentMethod)
      : undefined;
    const idempotencyKey = req.header("Idempotency-Key")?.trim() || String(req.body?.idempotencyKey ?? "").trim();

    const order = await createPaymentOrder({
      bookingId,
      amount: booking.totalAmount,
      paymentMethod,
      idempotencyKey,
    });

    booking.status = BookingStatus.PAYMENT_PENDING;
    booking.paymentTransactionId = order.paymentId;
    await booking.save();

    res.status(201).json({
      success: true,
      message: "Payment created successfully",
      data: order,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to create payment",
    });
  }
};

export const verifyPayment = async (req: Request, res: Response): Promise<void> => {
  try {
    const orderId = String(
      req.body?.razorpay_order_id ?? req.body?.razorpayOrderId ?? "",
    );
    const paymentId = String(
      req.body?.razorpay_payment_id ?? req.body?.razorpayPaymentId ?? "",
    );
    const bookingId = String(req.body?.bookingId ?? "");
    const signature = String(req.body?.razorpay_signature ?? req.body?.razorpaySignature ?? "");
    const secret = process.env.RAZORPAY_KEY_SECRET || "";

    if (!secret) {
      res.status(503).json({ success: false, message: "Payment provider is not configured" });
      return;
    }

    if (!orderId || !paymentId || !signature || !bookingId) {
      res.status(400).json({ success: false, message: "Missing payment identifiers" });
      return;
    }

    const expected = razorpayCheckoutSignature(orderId, paymentId, secret);
    if (!signaturesMatch(expected, signature)) {
      res.status(400).json({ success: false, message: "Invalid payment signature" });
      return;
    }

    const payment = await Payment.findOne({ where: { razorpayOrderId: orderId } });
    if (payment && payment.bookingId !== bookingId) {
      res.status(400).json({ success: false, message: "Payment does not match this booking" });
      return;
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      res.status(404).json({ success: false, message: "Booking not found" });
      return;
    }
    if (req.user && booking.userId.toString() !== req.user.id) {
      res.status(403).json({ success: false, message: "Forbidden" });
      return;
    }
    if (booking.expiresAt.getTime() <= Date.now()) {
      res.status(400).json({ success: false, message: "Booking hold has expired" });
      return;
    }
    if (!OPEN_HOLD_STATUSES.includes(booking.status)) {
      if (booking.status === BookingStatus.CONFIRMED && booking.paymentStatus === BookingPaymentStatus.SUCCESS) {
        res.status(200).json({ success: true, message: "Payment already verified" });
        return;
      }
      res.status(409).json({ success: false, message: "Booking is not awaiting payment" });
      return;
    }
    if (!payment) {
      res.status(404).json({ success: false, message: "Payment record not found" });
      return;
    }
    if (Math.round(Number(payment.amount) * 100) !== Math.round(Number(booking.totalAmount) * 100)) {
      res.status(400).json({ success: false, message: "Payment amount does not match the booking" });
      return;
    }

    await PaymentReconciliation.findOneAndUpdate(
      { paymentId: payment.id },
      {
        $setOnInsert: {
          paymentId: payment.id,
          bookingId,
          razorpayOrderId: orderId,
          razorpayPaymentId: paymentId,
          status: "pending",
          attempts: 0,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    try {
      await confirmBookingPayment(bookingId, payment.id);
      payment.status = PaymentStatus.SUCCESS;
      payment.razorpayPaymentId = paymentId;
      payment.paidAt = new Date();
      await payment.save();
      await recordCommission(payment);
      await PaymentReconciliation.updateOne(
        { paymentId: payment.id },
        { $set: { status: "processed", processedAt: new Date(), errorMessage: null }, $inc: { attempts: 1 } },
      );
      if (booking.couponCode) {
        await redeemCouponForBooking(booking);
      }
      void notifyUser(booking.userId.toString(), {
        title: "Payment successful",
        body: `${booking.bookingNumber} is confirmed. Your tickets are ready.`,
        type: "payment",
      });
    } catch (error) {
      await PaymentReconciliation.updateOne(
        { paymentId: payment.id },
        {
          $set: { status: "failed", errorMessage: error instanceof Error ? error.message : "Reconciliation failed" },
          $inc: { attempts: 1 },
        },
      );
      throw error;
    }

    res.status(200).json({
      success: true,
      message: "Payment verified successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to verify payment",
    });
  }
};

export const reconcilePendingPayments = async (): Promise<number> => {
  const pending = await PaymentReconciliation.find({
    status: { $in: ["pending", "failed"] },
  }).limit(100).lean();
  let reconciled = 0;
  for (const record of pending) {
    try {
      const payment = await Payment.findByPk(record.paymentId);
      if (!payment || payment.status !== PaymentStatus.SUCCESS) continue;
      const booking = await Booking.findById(record.bookingId);
      if (
        !booking ||
        booking.status === BookingStatus.CONFIRMED ||
        booking.expiresAt.getTime() <= Date.now()
      ) continue;
      await confirmBookingPayment(record.bookingId, record.paymentId);
      await PaymentReconciliation.updateOne(
        { _id: record._id },
        { $set: { status: "processed", processedAt: new Date(), errorMessage: null }, $inc: { attempts: 1 } },
      );
      reconciled += 1;
    } catch (error) {
      await PaymentReconciliation.updateOne(
        { _id: record._id },
        {
          $set: { status: "failed", errorMessage: error instanceof Error ? error.message : "Reconciliation failed" },
          $inc: { attempts: 1 },
        },
      );
    }
  }
  return reconciled;
};

/** Duplicate Razorpay deliveries are swallowed by the unique eventId index. */
export const handlePaymentWebhook = async (req: Request, res: Response): Promise<void> => {
  let eventId = "";
  try {
    eventId = String(
      req.header("x-razorpay-event-id") ?? req.body?.payload?.payment?.entity?.id ?? "",
    );
    const eventType = String(req.body?.event ?? "unknown");

    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || "";
    const webhookSignature = String(req.header("x-razorpay-signature") ?? "");
    if (!webhookSecret || !req.rawBody || !webhookSignature) {
      res.status(401).json({ success: false, message: "Invalid webhook signature" });
      return;
    }
    const expectedWebhook = razorpayWebhookSignature(req.rawBody, webhookSecret);
    if (!signaturesMatch(expectedWebhook, webhookSignature)) {
      res.status(401).json({ success: false, message: "Invalid webhook signature" });
      return;
    }

    if (!eventId) {
      res.status(400).json({ success: false, message: "Missing webhook event id" });
      return;
    }

    const paidEvent = eventType === "payment.captured" || eventType === "order.paid";

    try {
      await PaymentWebhookEvent.create({
        eventId,
        eventType,
        status: WebhookStatus.PROCESSING,
        payload: req.body,
        attempts: 1,
      });
    } catch {
      const existing = await PaymentWebhookEvent.findOne({ where: { eventId } });
      if (existing?.status === WebhookStatus.PROCESSED) {
        res.status(200).json({ success: true, message: "Duplicate webhook ignored" });
        return;
      }
      if (existing) {
        existing.attempts += 1;
        existing.status = WebhookStatus.PROCESSING;
        existing.errorMessage = null;
        await existing.save();
      } else {
        res.status(500).json({ success: false, message: "Webhook event could not be recorded" });
        return;
      }
    }

    const orderId = req.body?.payload?.payment?.entity?.order_id as string | undefined;
    if (paidEvent && orderId) {
      const payment = await Payment.findOne({ where: { razorpayOrderId: orderId } });
      if (payment) {
        const booking = await Booking.findById(payment.bookingId);
        if (
          booking &&
          booking.expiresAt.getTime() > Date.now() &&
          OPEN_HOLD_STATUSES.includes(booking.status)
        ) {
          const webhookPaymentId = String(
            req.body?.payload?.payment?.entity?.id ?? payment.razorpayPaymentId ?? "",
          );
          await PaymentReconciliation.findOneAndUpdate(
            { paymentId: payment.id },
            {
              $setOnInsert: {
                paymentId: payment.id,
                bookingId: payment.bookingId,
                razorpayOrderId: orderId,
                razorpayPaymentId: webhookPaymentId,
                status: "pending",
                attempts: 0,
              },
            },
            { upsert: true, new: true, setDefaultsOnInsert: true },
          );
          try {
            await confirmBookingPayment(payment.bookingId, payment.id);
            payment.status = PaymentStatus.SUCCESS;
            payment.razorpayPaymentId = webhookPaymentId || payment.razorpayPaymentId;
            payment.paidAt = new Date();
            await payment.save();
            await recordCommission(payment);
            await PaymentReconciliation.updateOne(
              { paymentId: payment.id },
              { $set: { status: "processed", processedAt: new Date(), errorMessage: null }, $inc: { attempts: 1 } },
            );
          } catch (error) {
            await PaymentReconciliation.updateOne(
              { paymentId: payment.id },
              {
                $set: { status: "failed", errorMessage: error instanceof Error ? error.message : "Webhook reconciliation failed" },
                $inc: { attempts: 1 },
              },
            );
            throw error;
          }
        }
        if (booking) {
          const confirmed = await Booking.findById(payment.bookingId);
          if (confirmed?.paymentStatus === BookingPaymentStatus.SUCCESS) {
            if (booking.couponCode) {
              await redeemCouponForBooking(booking).catch((error: unknown) => {
                console.error("Coupon redemption failed after webhook", error);
              });
            }
            void notifyUser(booking.userId.toString(), {
              title: "Payment successful",
              body: `${booking.bookingNumber} is confirmed. Your tickets are ready.`,
              type: "payment",
            });
          }
        }
      }
    }
    if (eventType === "payment.failed") {
      const failedOrderId = req.body?.payload?.payment?.entity?.order_id as string | undefined;
      if (failedOrderId) {
        const failedPayment = await Payment.findOne({ where: { razorpayOrderId: failedOrderId } });
        if (failedPayment) {
          failedPayment.status = PaymentStatus.FAILED;
          await failedPayment.save();
          const booking = await Booking.findById(failedPayment.bookingId);
          if (booking) {
            await Booking.updateOne(
              { _id: booking._id, status: { $in: OPEN_HOLD_STATUSES } },
              { $set: { paymentStatus: BookingPaymentStatus.FAILED } },
            );
            void notifyUser(booking.userId.toString(), {
              title: "Payment failed",
              body: `Payment for ${booking.bookingNumber} did not go through. You can try again before the hold expires.`,
              type: "payment",
            });
          }
        }
      }
    }
    if (eventType === "refund.processed" || eventType === "refund.failed") {
      const refundId = req.body?.payload?.refund?.entity?.id as string | undefined;
      if (refundId) {
        const refund = await PaymentRefund.findOne({ razorpayRefundId: refundId });
        if (refund) {
          refund.status = eventType === "refund.processed" ? "processed" : "failed";
          await refund.save();
          await refreshPaymentRefundStatus(refund.paymentId);
          const payment = await Payment.findByPk(refund.paymentId);
          if (payment) {
            const booking = await Booking.findById(payment.bookingId);
            if (booking) {
              void notifyUser(booking.userId.toString(), {
                title: eventType === "refund.processed" ? "Refund processed" : "Refund failed",
                body:
                  eventType === "refund.processed"
                    ? `A refund for ${booking.bookingNumber} was processed.`
                    : `A refund for ${booking.bookingNumber} could not be completed. Contact support.`,
                type: "payment",
              });
            }
          }
        }
      }
    }

    await PaymentWebhookEvent.update(
      { status: WebhookStatus.PROCESSED, processedAt: new Date() },
      { where: { eventId } },
    );

    res.status(200).json({ success: true });
  } catch (error) {
    const failedWebhook = await PaymentWebhookEvent.findOne({ where: { eventId } });
    if (failedWebhook) {
      failedWebhook.status = WebhookStatus.FAILED;
      failedWebhook.errorMessage = error instanceof Error ? error.message : "Webhook processing failed";
      failedWebhook.attempts += 1;
      await failedWebhook.save();
    }
    res.status(200).json({
      success: false,
      message: error instanceof Error ? error.message : "Webhook processing failed",
    });
  }
};
