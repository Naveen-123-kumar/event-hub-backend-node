import { Document, model, Schema } from "mongoose";

export interface IPaymentReconciliation extends Document {
  paymentId: string;
  bookingId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  status: "pending" | "processed" | "failed";
  attempts: number;
  errorMessage?: string;
  processedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const paymentReconciliationSchema = new Schema<IPaymentReconciliation>(
  {
    paymentId: { type: String, required: true, unique: true, index: true },
    bookingId: { type: String, required: true, index: true },
    razorpayOrderId: { type: String, required: true, index: true },
    razorpayPaymentId: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ["pending", "processed", "failed"],
      default: "pending",
      required: true,
      index: true,
    },
    attempts: { type: Number, default: 0, min: 0 },
    errorMessage: { type: String, trim: true, maxlength: 2000 },
    processedAt: { type: Date },
  },
  { timestamps: true },
);

export const PaymentReconciliation = model<IPaymentReconciliation>(
  "PaymentReconciliation",
  paymentReconciliationSchema,
);
