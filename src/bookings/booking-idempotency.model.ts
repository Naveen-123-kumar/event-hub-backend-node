import { Document, model, Schema, Types } from "mongoose";

export interface IBookingIdempotency extends Document {
  userId: Types.ObjectId;
  idempotencyKey: string;
  requestHash: string;
  bookingId: Types.ObjectId;
  expiresAt: Date;
  createdAt: Date;
}

const bookingIdempotencySchema = new Schema<IBookingIdempotency>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 120 },
    requestHash: { type: String, required: true, trim: true, maxlength: 64 },
    bookingId: { type: Schema.Types.ObjectId, ref: "Booking", required: true },
    expiresAt: { type: Date, required: true, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

bookingIdempotencySchema.index(
  { userId: 1, idempotencyKey: 1 },
  { unique: true },
);

export const BookingIdempotency = model<IBookingIdempotency>(
  "BookingIdempotency",
  bookingIdempotencySchema,
);
