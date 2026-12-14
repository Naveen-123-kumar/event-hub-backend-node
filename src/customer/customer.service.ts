import { Types } from "mongoose";
import { Event } from "../modules/events/event.model";
import { EventStatus } from "../modules/events/event.types";
import { Booking } from "../bookings/booking.model";
import { BookingStatus, OPEN_HOLD_STATUSES, PaymentStatus } from "../bookings/booking.types";
import { env } from "../config/env";
import {
  CustomerPreferences,
  EventReview,
  Coupon,
  CouponRedemption,
  type ICoupon,
} from "./customer.model";

async function getOrCreatePreferences(userId: string) {
  if (!Types.ObjectId.isValid(userId)) throw new Error("Invalid user ID");
  const existing = await CustomerPreferences.findOne({ userId: new Types.ObjectId(userId) });
  if (existing) return existing;
  return CustomerPreferences.create({
    userId: new Types.ObjectId(userId),
    wishlistEventIds: [],
    recentlyViewedEventIds: [],
  });
}

export async function getCustomerPreferences(userId: string) {
  return getOrCreatePreferences(userId);
}

export async function updateNotificationPreferences(
  userId: string,
  prefs: Partial<{ booking: boolean; payment: boolean; event: boolean; marketing: boolean }>,
) {
  const doc = await getOrCreatePreferences(userId);
  doc.notificationPreferences = {
    ...doc.notificationPreferences,
    ...prefs,
  };
  await doc.save();
  return doc;
}

export async function toggleWishlist(userId: string, eventId: string) {
  if (!Types.ObjectId.isValid(eventId)) throw new Error("Invalid event ID");
  const event = await Event.findById(eventId).select("_id");
  if (!event) throw new Error("Event not found");
  const doc = await getOrCreatePreferences(userId);
  const exists = doc.wishlistEventIds.some((id) => id.toString() === eventId);
  if (exists) {
    doc.wishlistEventIds = doc.wishlistEventIds.filter((id) => id.toString() !== eventId);
  } else {
    doc.wishlistEventIds.unshift(new Types.ObjectId(eventId));
  }
  await doc.save();
  return { wishlisted: !exists, wishlistEventIds: doc.wishlistEventIds.map((id) => id.toString()) };
}

export async function listWishlist(userId: string) {
  const doc = await getOrCreatePreferences(userId);
  const events = await Event.find({
    _id: { $in: doc.wishlistEventIds },
    status: EventStatus.PUBLISHED,
  })
    .populate("organizationId", "name")
    .lean();
  return events;
}

export async function trackRecentlyViewed(userId: string, eventId: string) {
  if (!Types.ObjectId.isValid(eventId)) throw new Error("Invalid event ID");
  const doc = await getOrCreatePreferences(userId);
  const next = [
    new Types.ObjectId(eventId),
    ...doc.recentlyViewedEventIds.filter((id) => id.toString() !== eventId),
  ].slice(0, 20);
  doc.recentlyViewedEventIds = next;
  await doc.save();
  return doc.recentlyViewedEventIds.map((id) => id.toString());
}

export async function listRecentlyViewed(userId: string) {
  const doc = await getOrCreatePreferences(userId);
  const events = await Event.find({
    _id: { $in: doc.recentlyViewedEventIds },
    status: EventStatus.PUBLISHED,
  })
    .populate("organizationId", "name")
    .lean();
  const order = new Map(doc.recentlyViewedEventIds.map((id, index) => [id.toString(), index]));
  return events.sort(
    (a, b) => (order.get(a._id.toString()) ?? 0) - (order.get(b._id.toString()) ?? 0),
  );
}

export async function createEventReview(
  userId: string,
  input: { eventId: string; rating: number; title?: string; body?: string; bookingId?: string },
) {
  if (!Types.ObjectId.isValid(input.eventId)) throw new Error("Invalid event ID");
  const event = await Event.findById(input.eventId).select("_id endDate status");
  if (!event) throw new Error("Event not found");
  if (event.endDate > new Date()) {
    throw new Error("Reviews open after the event ends");
  }
  const attended = await Booking.findOne({
    userId: new Types.ObjectId(userId),
    eventId: event._id,
    status: BookingStatus.CONFIRMED,
    paymentStatus: PaymentStatus.SUCCESS,
  }).select("_id");
  if (!attended) throw new Error("Only confirmed attendees can review this event");

  return EventReview.findOneAndUpdate(
    { eventId: event._id, userId: new Types.ObjectId(userId) },
    {
      $set: {
        rating: input.rating,
        title: input.title,
        body: input.body,
        bookingId: attended._id,
      },
    },
    { upsert: true, new: true, runValidators: true },
  );
}

export async function listEventReviews(eventId: string, page = 1, limit = 20) {
  if (!Types.ObjectId.isValid(eventId)) throw new Error("Invalid event ID");
  const filter = { eventId: new Types.ObjectId(eventId) };
  const [data, total, avg] = await Promise.all([
    EventReview.find(filter)
      .populate("userId", "name email")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    EventReview.countDocuments(filter),
    EventReview.aggregate([
      { $match: filter },
      { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
    ]),
  ]);
  return {
    data,
    averageRating: avg[0]?.average ?? 0,
    reviewCount: avg[0]?.count ?? total,
    pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
  };
}

function currentCouponEnvironment(): "development" | "staging" | "production" {
  if (env.nodeEnv === "production") return "production";
  if (env.nodeEnv === "staging" || env.nodeEnv === "test") return "staging";
  return "development";
}

export async function validateCoupon(
  code: string,
  options: {
    organizationId?: string;
    userId?: string;
    totalAmount?: number;
  } = {},
) {
  const normalized = code.trim().toUpperCase();
  if (!normalized) throw new Error("Promo code is required");

  const coupon = await Coupon.findOne({ code: normalized });
  if (!coupon || !coupon.active) throw new Error("Promo code is invalid or inactive");

  if (coupon.environments?.length) {
    const envName = currentCouponEnvironment();
    if (!coupon.environments.includes(envName)) {
      throw new Error("Promo code is not available in this environment");
    }
  }

  if (coupon.expiresAt && coupon.expiresAt.getTime() < Date.now()) {
    throw new Error("Promo code has expired");
  }

  if (coupon.maxRedemptions != null && coupon.redeemedCount >= coupon.maxRedemptions) {
    throw new Error("Promo code redemption limit reached");
  }

  if (
    coupon.organizationId &&
    options.organizationId &&
    coupon.organizationId.toString() !== options.organizationId
  ) {
    throw new Error("Promo code is not valid for this organization");
  }

  if (options.totalAmount != null && coupon.minOrderAmount != null) {
    if (options.totalAmount < coupon.minOrderAmount) {
      throw new Error(`Minimum order amount is ₹${coupon.minOrderAmount}`);
    }
  }

  if (options.userId && coupon.perCustomerLimit != null) {
    const [redeemedByUser, openHolds] = await Promise.all([
      CouponRedemption.countDocuments({
        couponId: coupon._id,
        userId: new Types.ObjectId(options.userId),
      }),
      Booking.countDocuments({
        userId: new Types.ObjectId(options.userId),
        couponCode: coupon.code,
        status: { $in: OPEN_HOLD_STATUSES },
      }),
    ]);
    if (redeemedByUser + openHolds >= coupon.perCustomerLimit) {
      throw new Error("You have reached the per-customer limit for this promo code");
    }
  }

  return coupon;
}

export function applyCouponDiscount(
  totalAmount: number,
  coupon: {
    percentOff?: number | null;
    amountOff?: number | null;
    maxDiscountAmount?: number | null;
  },
) {
  let discount = 0;
  if (coupon.percentOff) discount = (totalAmount * coupon.percentOff) / 100;
  if (coupon.amountOff) discount = Math.max(discount, coupon.amountOff);
  if (coupon.maxDiscountAmount != null) {
    discount = Math.min(discount, coupon.maxDiscountAmount);
  }
  discount = Math.min(discount, totalAmount);
  discount = Number(discount.toFixed(2));
  return {
    discount,
    finalAmount: Math.max(0, Number((totalAmount - discount).toFixed(2))),
  };
}

export async function quoteCouponForUser(
  code: string,
  userId: string,
  totalAmount: number,
  organizationId?: string,
) {
  const coupon = await validateCoupon(code, { userId, totalAmount, organizationId });
  const pricing = applyCouponDiscount(totalAmount, coupon);
  return {
    code: coupon.code,
    description: coupon.description,
    percentOff: coupon.percentOff,
    amountOff: coupon.amountOff,
    maxDiscountAmount: coupon.maxDiscountAmount,
    minOrderAmount: coupon.minOrderAmount,
    ...pricing,
  };
}

/** Atomically records a successful redemption after payment. Safe under concurrency. */
export async function redeemCouponForBooking(booking: {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  couponCode?: string;
  discountAmount?: number;
}) {
  if (!booking.couponCode || !booking.discountAmount || booking.discountAmount <= 0) {
    return null;
  }

  const existing = await CouponRedemption.findOne({ bookingId: booking._id });
  if (existing) return existing;

  const current = await Coupon.findOne({ code: booking.couponCode, active: true });
  if (!current) throw new Error("Promo code is no longer available for redemption");

  if (current.perCustomerLimit != null) {
    const used = await CouponRedemption.countDocuments({
      couponId: current._id,
      userId: booking.userId,
    });
    if (used >= current.perCustomerLimit) {
      throw new Error("Per-customer promo limit exceeded");
    }
  }

  const coupon = await Coupon.findOneAndUpdate(
    {
      _id: current._id,
      active: true,
      ...(current.maxRedemptions != null
        ? { redeemedCount: { $lt: current.maxRedemptions } }
        : {}),
    },
    { $inc: { redeemedCount: 1 } },
    { new: true },
  );

  if (!coupon) {
    throw new Error("Promo code redemption limit reached");
  }

  try {
    return await CouponRedemption.create({
      couponId: coupon._id,
      code: coupon.code,
      userId: booking.userId,
      bookingId: booking._id,
      discountAmount: booking.discountAmount,
    });
  } catch (error) {
    await Coupon.updateOne({ _id: coupon._id }, { $inc: { redeemedCount: -1 } });
    const duplicate =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: number }).code === 11000;
    if (duplicate) {
      return CouponRedemption.findOne({ bookingId: booking._id });
    }
    throw error;
  }
}

export type { ICoupon };
