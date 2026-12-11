import { Op } from "sequelize";
import { Types } from "mongoose";
import { Booking } from "../bookings/booking.model";
import { Payment } from "./payment.model";
import { PaymentStatus } from "./payment.types";
import { PaymentRefund } from "./payment-admin.model";
import { Event } from "../modules/events/event.model";
import { searchRegex } from "../utils/search";

export async function listPlatformPayments(input: {
  page: number;
  limit: number;
  organizationId?: string;
  status?: PaymentStatus;
  q?: string;
}) {
  const where: Record<string | symbol, unknown> = {};
  if (input.status) where.status = input.status;
  let scopedOrganizationId: Types.ObjectId | undefined;
  if (input.organizationId) {
    if (!Types.ObjectId.isValid(input.organizationId)) throw new Error("Invalid organization ID");
    scopedOrganizationId = new Types.ObjectId(input.organizationId);
    const bookingIds = await Booking.find({ organizationId: scopedOrganizationId }).distinct("_id");
    where.bookingId = { [Op.in]: bookingIds.map((id) => id.toString()) };
  }
  if (input.q?.trim()) {
    const term = input.q.trim().replace(/[\\%_]/g, "\\$&");
    const regex = searchRegex(input.q);
    const eventIds = await Event.find({
      title: regex,
      ...(scopedOrganizationId ? { organizationId: scopedOrganizationId } : {}),
    }).distinct("_id");
    const matchingBookingIds = await Booking.find({
      ...(scopedOrganizationId ? { organizationId: scopedOrganizationId } : {}),
      $or: [
        { bookingNumber: regex },
        ...(eventIds.length ? [{ eventId: { $in: eventIds } }] : []),
      ],
    }).distinct("_id");
    where[Op.or] = [
      { bookingId: { [Op.like]: `%${term}%` } },
      { razorpayOrderId: { [Op.like]: `%${term}%` } },
      { razorpayPaymentId: { [Op.like]: `%${term}%` } },
      { status: { [Op.like]: `%${term}%` } },
      ...(matchingBookingIds.length
        ? [{ bookingId: { [Op.in]: matchingBookingIds.map((id) => id.toString()) } }]
        : []),
    ];
  }
  const { rows, count } = await Payment.findAndCountAll({
    where,
    order: [["createdAt", "DESC"]],
    limit: input.limit,
    offset: (input.page - 1) * input.limit,
  });
  const ids = rows.map((row) => row.id);
  const bookingIds = [...new Set(rows.map((row) => row.bookingId))];
  const [bookings, refunds] = await Promise.all([
    Booking.find({ _id: { $in: bookingIds } }).select("bookingNumber organizationId").lean(),
    PaymentRefund.aggregate([
      { $match: { paymentId: { $in: ids }, status: { $in: ["pending", "processed"] } } },
      { $group: { _id: "$paymentId", amountPaise: { $sum: "$amountPaise" } } },
    ]),
  ]);
  const bookingNumbers = new Map(bookings.map((row) => [row._id.toString(), row.bookingNumber]));
  const refundAmounts = new Map(refunds.map((row) => [row._id, row.amountPaise]));
  return {
    data: rows.map((row) => ({
      ...row.get({ plain: true }),
      bookingNumber: bookingNumbers.get(row.bookingId),
      refundedAmount: (refundAmounts.get(row.id) ?? 0) / 100,
    })),
    pagination: {
      page: input.page,
      limit: input.limit,
      total: count,
      pages: Math.ceil(count / input.limit),
    },
  };
}

export async function listPaymentRefunds(paymentId: string) {
  return PaymentRefund.find({ paymentId }).sort({ createdAt: -1 }).lean();
}

export async function refreshPaymentRefundStatus(paymentId: string) {
  const payment = await Payment.findByPk(paymentId);
  if (!payment || !payment.razorpayPaymentId) return;
  const refunds = await PaymentRefund.find({ paymentId, status: "processed" }).lean();
  const refundedPaise = refunds.reduce((total, refund) => total + refund.amountPaise, 0);
  const paymentAmountPaise = Math.round(Number(payment.amount) * 100);
  if (refundedPaise >= paymentAmountPaise) {
    payment.status = PaymentStatus.REFUNDED;
    payment.refundedAt = new Date();
    await payment.save();
  }
}
