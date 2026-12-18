import razorpay from "../integrations/razorpay/razorpay.client";
import { Payment } from "./payment.model";
import { PaymentMethod, PaymentStatus } from "./payment.types";
import { PaymentInitiation, PaymentInitiationStatus } from "./payment-initiation.model";
import sequelize from "../config/mysql";

interface CreatePaymentInput {
  bookingId: string;
  amount: number;
  currency?: string;
  paymentMethod?: PaymentMethod;
  idempotencyKey?: string;
}

export const createPaymentOrder = async ({
  bookingId,
  amount,
  currency = "INR",
  paymentMethod,
  idempotencyKey,
}: CreatePaymentInput) => {
  if (!idempotencyKey || idempotencyKey.length > 120) {
    throw new Error("A valid Idempotency-Key header is required");
  }

  return sequelize.transaction(async (transaction) => {
    const [initiated, created] = await PaymentInitiation.findOrCreate({
      where: { bookingId },
      defaults: {
        bookingId,
        idempotencyKey,
        status: PaymentInitiationStatus.PROCESSING,
      },
      transaction,
    });

    if (!created && initiated.idempotencyKey !== idempotencyKey) {
      throw new Error("This booking already has a different payment initiation");
    }

    if (initiated.razorpayOrderId) {
      const existingPayment = await Payment.findOne({
        where: { bookingId },
        transaction,
      });
      if (existingPayment) {
        if (paymentMethod && !existingPayment.paymentMethod) {
          existingPayment.paymentMethod = paymentMethod;
          await existingPayment.save({ transaction });
        }
        return {
          paymentId: existingPayment.id,
          razorpayOrderId: existingPayment.razorpayOrderId,
          amount: existingPayment.amount,
          amountPaise: Math.round(existingPayment.amount * 100),
          currency: existingPayment.currency,
          keyId: process.env.RAZORPAY_KEY_ID,
          paymentMethod: existingPayment.paymentMethod,
        };
      }
      const [payment] = await Payment.findOrCreate({
        where: { bookingId },
        defaults: {
          bookingId,
          idempotencyKey,
          razorpayOrderId: initiated.razorpayOrderId,
          amount,
          currency,
          status: PaymentStatus.CREATED,
          paymentMethod: paymentMethod ?? null,
        },
        transaction,
      });
      return {
        paymentId: payment.id,
        razorpayOrderId: payment.razorpayOrderId,
        amount: payment.amount,
        amountPaise: Math.round(payment.amount * 100),
        currency: payment.currency,
        keyId: process.env.RAZORPAY_KEY_ID,
        paymentMethod: payment.paymentMethod,
      };
    }

    if (!created && initiated.status === PaymentInitiationStatus.PROCESSING) {
      throw new Error("Payment initiation is already in progress");
    }

    let razorpayOrder;
    try {
      razorpayOrder = await razorpay.orders.create({
        amount: Math.round(amount * 100),
        currency,
        receipt: `booking_${bookingId}`,
      });
    } catch (error) {
      initiated.status = PaymentInitiationStatus.FAILED;
      initiated.errorMessage = error instanceof Error ? error.message : "Razorpay order creation failed";
      await initiated.save({ transaction });
      throw error;
    }

    initiated.razorpayOrderId = razorpayOrder.id;
    initiated.status = PaymentInitiationStatus.READY;
    initiated.errorMessage = null;
    await initiated.save({ transaction });

    const [payment] = await Payment.findOrCreate({
      where: { bookingId },
      defaults: {
        bookingId,
        idempotencyKey,
        razorpayOrderId: razorpayOrder.id,
        amount,
        currency,
        status: PaymentStatus.CREATED,
        paymentMethod: paymentMethod ?? null,
      },
      transaction,
    });

    return {
      paymentId: payment.id,
      razorpayOrderId: payment.razorpayOrderId,
      amount: payment.amount,
      amountPaise: razorpayOrder.amount,
      currency: payment.currency,
      keyId: process.env.RAZORPAY_KEY_ID,
      paymentMethod: payment.paymentMethod,
    };
  });
};
