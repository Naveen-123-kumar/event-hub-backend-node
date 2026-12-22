import { Types } from "mongoose";
import { Booking } from "../bookings/booking.model";
import { BookingStatus, OPEN_HOLD_STATUSES, PaymentStatus } from "../bookings/booking.types";
import { User } from "../modules/auth/auth.model";
import { Event } from "../modules/events/event.model";
import { EventStatus } from "../modules/events/event.types";
import { Organization } from "../modules/organizations/organization.model";
import { Payment as SqlPayment } from "../payments/payment.model";
import { PaymentStatus as SqlPaymentStatus } from "../payments/payment.types";
import { PaymentRefund, PaymentCommission } from "../payments/payment-admin.model";
import { Op } from "sequelize";

const PAYMENT_BOOKING_BATCH_SIZE = 500;

async function bookingTotals(match: Record<string, unknown>) {
  const [row] = await Booking.aggregate<{ revenue: number; confirmed: number; openHolds: number }>([
    { $match: match },
    {
      $group: {
        _id: null,
        revenue: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$status", BookingStatus.CONFIRMED] },
                  { $eq: ["$paymentStatus", PaymentStatus.SUCCESS] },
                ],
              },
              "$totalAmount",
              0,
            ],
          },
        },
        confirmed: {
          $sum: { $cond: [{ $eq: ["$status", BookingStatus.CONFIRMED] }, 1, 0] },
        },
        openHolds: {
          $sum: { $cond: [{ $in: ["$status", OPEN_HOLD_STATUSES] }, 1, 0] },
        },
      },
    },
  ]);
  return {
    revenue: row?.revenue ?? 0,
    confirmedBookings: row?.confirmed ?? 0,
    openHolds: row?.openHolds ?? 0,
  };
}

export async function paymentTotals(bookingIds?: string[]) {
  const where: Record<string | symbol, unknown> = {};
  if (bookingIds) where.bookingId = { [Op.in]: bookingIds };
  const successfulWhere = { ...where, status: SqlPaymentStatus.SUCCESS };
  const [paymentCount, successfulPayments, grossRevenue, refundTotals, commissionTotals] =
    await Promise.all([
      SqlPayment.count({ where }),
      SqlPayment.count({ where: successfulWhere }),
      SqlPayment.sum("amount", { where: successfulWhere }),
      PaymentRefund.aggregate([
        {
          $match: {
            ...(bookingIds ? { bookingId: { $in: bookingIds } } : {}),
            status: "processed",
          },
        },
        { $group: { _id: null, amountPaise: { $sum: "$amountPaise" }, count: { $sum: 1 } } },
      ]),
      PaymentCommission.aggregate([
        { $match: bookingIds ? { bookingId: { $in: bookingIds } } : {} },
        { $group: { _id: null, commissionPaise: { $sum: "$commissionPaise" } } },
      ]),
    ]);
  const refundedAmount = Number(refundTotals[0]?.amountPaise ?? 0) / 100;
  const gross = Number(grossRevenue ?? 0);
  return {
    paymentCount,
    successfulPayments,
    refunds: Number(refundTotals[0]?.count ?? 0),
    grossRevenue: gross,
    refundAmount: refundedAmount,
    revenue: Math.max(0, gross - refundedAmount),
    commissionRevenue: Number(commissionTotals[0]?.commissionPaise ?? 0) / 100,
  };
}

export const platformReport = async () => {
  const [organizations, users, events, publishedEvents, bookings, totals, financials] = await Promise.all([
    Organization.countDocuments(),
    User.countDocuments(),
    Event.countDocuments(),
    Event.countDocuments({ status: EventStatus.PUBLISHED }),
    Booking.countDocuments(),
    bookingTotals({}),
    paymentTotals(),
  ]);
  return { organizations, users, events, publishedEvents, bookings, ...totals, ...financials };
};

export const organizationReport = async (organizationId: string) => {
  if (!Types.ObjectId.isValid(organizationId)) {
    throw new Error("Invalid organization ID");
  }
  const orgId = new Types.ObjectId(organizationId);
  const [events, publishedEvents, bookings, totals, financials] = await Promise.all([
    Event.countDocuments({ organizationId: orgId }),
    Event.countDocuments({ organizationId: orgId, status: EventStatus.PUBLISHED }),
    Booking.countDocuments({ organizationId: orgId }),
    bookingTotals({ organizationId: orgId }),
    organizationPaymentTotals(orgId),
  ]);
  return { organizationId, events, publishedEvents, bookings, ...totals, ...financials };
};

async function organizationPaymentTotals(organizationId: Types.ObjectId) {
  const cursor = Booking.find({ organizationId }).select("_id").lean().cursor({
    batchSize: PAYMENT_BOOKING_BATCH_SIZE,
  });
  let bookingIds: string[] = [];
  let paymentCount = 0;
  let successfulPayments = 0;
  let refunds = 0;
  let grossRevenue = 0;
  let refundAmount = 0;
  let commissionRevenue = 0;

  const collectBatch = async () => {
    if (bookingIds.length === 0) return;
    const totals = await paymentTotals(bookingIds);
    paymentCount += totals.paymentCount;
    successfulPayments += totals.successfulPayments;
    refunds += totals.refunds;
    grossRevenue += totals.grossRevenue;
    refundAmount += totals.refundAmount;
    commissionRevenue += totals.commissionRevenue;
    bookingIds = [];
  };

  try {
    for await (const booking of cursor) {
      bookingIds.push(booking._id.toString());
      if (bookingIds.length === PAYMENT_BOOKING_BATCH_SIZE) await collectBatch();
    }
    await collectBatch();
  } finally {
    await cursor.close();
  }

  return {
    paymentCount,
    successfulPayments,
    refunds,
    grossRevenue,
    refundAmount,
    revenue: Math.max(0, grossRevenue - refundAmount),
    commissionRevenue,
  };
}
