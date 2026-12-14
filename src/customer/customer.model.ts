import { Document, Schema, Types, model } from "mongoose";

export interface ICustomerPreferences extends Document {
  userId: Types.ObjectId;
  wishlistEventIds: Types.ObjectId[];
  recentlyViewedEventIds: Types.ObjectId[];
  notificationPreferences: {
    booking: boolean;
    payment: boolean;
    event: boolean;
    marketing: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

export interface IEventReview extends Document {
  eventId: Types.ObjectId;
  userId: Types.ObjectId;
  bookingId?: Types.ObjectId;
  rating: number;
  title?: string;
  body?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type CouponEnvironment = "development" | "staging" | "production";

export interface ICoupon extends Document {
  code: string;
  description?: string;
  percentOff?: number;
  amountOff?: number;
  active: boolean;
  maxRedemptions?: number;
  redeemedCount: number;
  perCustomerLimit?: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number;
  expiresAt?: Date;
  organizationId?: Types.ObjectId;
  /** If set, coupon is only valid when NODE_ENV is one of these values. */
  environments?: CouponEnvironment[];
  createdAt: Date;
  updatedAt: Date;
}

export interface ICouponRedemption extends Document {
  couponId: Types.ObjectId;
  code: string;
  userId: Types.ObjectId;
  bookingId: Types.ObjectId;
  discountAmount: number;
  createdAt: Date;
  updatedAt: Date;
}

const customerPreferencesSchema = new Schema<ICustomerPreferences>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
    wishlistEventIds: [{ type: Schema.Types.ObjectId, ref: "Event" }],
    recentlyViewedEventIds: [{ type: Schema.Types.ObjectId, ref: "Event" }],
    notificationPreferences: {
      booking: { type: Boolean, default: true },
      payment: { type: Boolean, default: true },
      event: { type: Boolean, default: true },
      marketing: { type: Boolean, default: false },
    },
  },
  { timestamps: true },
);

const eventReviewSchema = new Schema<IEventReview>(
  {
    eventId: { type: Schema.Types.ObjectId, ref: "Event", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    bookingId: { type: Schema.Types.ObjectId, ref: "Booking" },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, trim: true, maxlength: 120 },
    body: { type: String, trim: true, maxlength: 2000 },
  },
  { timestamps: true },
);

eventReviewSchema.index({ eventId: 1, userId: 1 }, { unique: true });

const couponSchema = new Schema<ICoupon>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 40 },
    description: { type: String, trim: true, maxlength: 200 },
    percentOff: { type: Number, min: 1, max: 100 },
    amountOff: { type: Number, min: 1 },
    active: { type: Boolean, default: true, index: true },
    maxRedemptions: { type: Number, min: 1 },
    redeemedCount: { type: Number, default: 0, min: 0 },
    perCustomerLimit: { type: Number, min: 1 },
    minOrderAmount: { type: Number, min: 0 },
    maxDiscountAmount: { type: Number, min: 0 },
    expiresAt: { type: Date },
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", index: true },
    environments: {
      type: [String],
      enum: ["development", "staging", "production"],
      default: undefined,
    },
  },
  { timestamps: true },
);

const couponRedemptionSchema = new Schema<ICouponRedemption>(
  {
    couponId: { type: Schema.Types.ObjectId, ref: "Coupon", required: true, index: true },
    code: { type: String, required: true, uppercase: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    bookingId: { type: Schema.Types.ObjectId, ref: "Booking", required: true, unique: true },
    discountAmount: { type: Number, required: true, min: 0 },
  },
  { timestamps: true },
);

couponRedemptionSchema.index({ couponId: 1, userId: 1 });

export const CustomerPreferences = model<ICustomerPreferences>(
  "CustomerPreferences",
  customerPreferencesSchema,
);
export const EventReview = model<IEventReview>("EventReview", eventReviewSchema);
export const Coupon = model<ICoupon>("Coupon", couponSchema);
export const CouponRedemption = model<ICouponRedemption>("CouponRedemption", couponRedemptionSchema);
