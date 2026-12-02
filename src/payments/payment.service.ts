import razorpay from "../integrations/razorpay/razorpay.client";
import { Payment } from "./payment.model";
import { PaymentMethod, PaymentStatus } from "./payment.types";

interface CreatePaymentInput {
  bookingId: string;
  amount: number;
  currency?: string;
  paymentMethod?: PaymentMethod;
}

export const createPaymentOrder = async ({
  bookingId,
  amount,
  currency = "INR",
  paymentMethod,
}: CreatePaymentInput) => {
  const existingPayment = await Payment.findOne({
    where: {
      bookingId,
      status: PaymentStatus.CREATED,
    },
  });

  if (existingPayment) {
    if (paymentMethod && !existingPayment.paymentMethod) {
      existingPayment.paymentMethod = paymentMethod;
      await existingPayment.save();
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

  const razorpayOrder = await razorpay.orders.create({
    amount: Math.round(amount * 100),
    currency,
    receipt: `booking_${bookingId}`,
  });

  const payment = await Payment.create({
    bookingId,
    razorpayOrderId: razorpayOrder.id,
    amount,
    currency,
    status: PaymentStatus.CREATED,
    paymentMethod: paymentMethod ?? null,
  });

  return {
    paymentId: payment.id,
    razorpayOrderId: razorpayOrder.id,
    amount,
    amountPaise: razorpayOrder.amount,
    currency: razorpayOrder.currency,
    keyId: process.env.RAZORPAY_KEY_ID,
    paymentMethod: payment.paymentMethod,
  };
};
