import { Document, model, Schema } from "mongoose";

export interface IPaymentRefund extends Document {
  paymentId: string;
  bookingId: string;
  razorpayPaymentId: string;
  razorpayRefundId?: string;
  amountPaise: number;
  reason: string;
  idempotencyKey: string;
  actorId: string;
  status: "pending" | "processed" | "failed";
  createdAt: Date;
}

const paymentRefundSchema = new Schema<IPaymentRefund>(
  {
    paymentId: { type: String, required: true, index: true },
    bookingId: { type: String, required: true, index: true },
    razorpayPaymentId: { type: String, required: true },
    razorpayRefundId: { type: String, sparse: true, unique: true },
    amountPaise: { type: Number, required: true, min: 1 },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    idempotencyKey: { type: String, required: true, unique: true },
    actorId: { type: String, required: true },
    status: { type: String, enum: ["pending", "processed", "failed"], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

paymentRefundSchema.index(
  { paymentId: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: "pending" } },
);
export const PaymentRefund = model<IPaymentRefund>("PaymentRefund", paymentRefundSchema);

export interface IPaymentCommission extends Document {
  paymentId: string;
  bookingId: string;
  amountPaise: number;
  commissionRateBps: number;
  commissionPaise: number;
}

const paymentCommissionSchema = new Schema<IPaymentCommission>(
  {
    paymentId: { type: String, required: true, unique: true },
    bookingId: { type: String, required: true, index: true },
    amountPaise: { type: Number, required: true, min: 0 },
    commissionRateBps: { type: Number, required: true, min: 0, max: 10000 },
    commissionPaise: { type: Number, required: true, min: 0 },
  },
  { timestamps: true },
);

export const PaymentCommission = model<IPaymentCommission>(
  "PaymentCommission",
  paymentCommissionSchema,
);
