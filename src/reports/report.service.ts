import { Types } from "mongoose";
import { Booking } from "../bookings/booking.model";
import { BookingStatus, OPEN_HOLD_STATUSES, PaymentStatus } from "../bookings/booking.types";
import { User } from "../modules/auth/auth.model";
import { Event } from "../modules/events/event.model";
import { EventStatus } from "../modules/events/event.types";
import { Organization } from "../modules/organizations/organization.model";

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

export const platformReport = async () => {
  const [organizations, users, events, publishedEvents, bookings, totals] = await Promise.all([
    Organization.countDocuments(),
    User.countDocuments(),
    Event.countDocuments(),
    Event.countDocuments({ status: EventStatus.PUBLISHED }),
    Booking.countDocuments(),
    bookingTotals({}),
  ]);
  return { organizations, users, events, publishedEvents, bookings, ...totals };
};

export const organizationReport = async (organizationId: string) => {
  if (!Types.ObjectId.isValid(organizationId)) {
    throw new Error("Invalid organization ID");
  }
  const orgId = new Types.ObjectId(organizationId);
  const [events, publishedEvents, bookings, totals] = await Promise.all([
    Event.countDocuments({ organizationId: orgId }),
    Event.countDocuments({ organizationId: orgId, status: EventStatus.PUBLISHED }),
    Booking.countDocuments({ organizationId: orgId }),
    bookingTotals({ organizationId: orgId }),
  ]);
  return { organizationId, events, publishedEvents, bookings, ...totals };
};
