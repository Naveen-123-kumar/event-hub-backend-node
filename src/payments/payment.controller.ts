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

    const order = await createPaymentOrder({
      bookingId,
      amount: booking.totalAmount,
      paymentMethod,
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

    if (payment) {
      payment.status = PaymentStatus.SUCCESS;
      payment.razorpayPaymentId = paymentId || payment.razorpayPaymentId;
      payment.paidAt = new Date();
      await payment.save();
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
    if (booking.status !== BookingStatus.CONFIRMED) {
      booking.status = BookingStatus.CONFIRMED;
      booking.paymentStatus = BookingPaymentStatus.SUCCESS;
      booking.paymentTransactionId = payment?.id ?? paymentId;
      await booking.save();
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

/** Duplicate Razorpay deliveries are swallowed by the unique eventId index. */
export const handlePaymentWebhook = async (req: Request, res: Response): Promise<void> => {
  try {
    const eventId = String(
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
      res.status(200).json({ success: true, message: "Duplicate webhook ignored" });
      return;
    }

    const orderId = req.body?.payload?.payment?.entity?.order_id as string | undefined;
    if (paidEvent && orderId) {
      const payment = await Payment.findOne({ where: { razorpayOrderId: orderId } });
      if (payment) {
        payment.status = PaymentStatus.SUCCESS;
        payment.paidAt = new Date();
        await payment.save();
        await Booking.findByIdAndUpdate(payment.bookingId, {
          status: BookingStatus.CONFIRMED,
          paymentStatus: BookingPaymentStatus.SUCCESS,
        });
      }
    }

    await PaymentWebhookEvent.update(
      { status: WebhookStatus.PROCESSED, processedAt: new Date() },
      { where: { eventId } },
    );

    res.status(200).json({ success: true });
  } catch (error) {
    res.status(200).json({
      success: false,
      message: error instanceof Error ? error.message : "Webhook processing failed",
    });
  }
};
