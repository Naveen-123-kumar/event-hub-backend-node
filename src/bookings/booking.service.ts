import { Types } from "mongoose";
import crypto from "crypto";
import { User } from "../modules/auth/auth.model";
import { UserRole } from "../modules/auth/auth.types";
import { searchRegex } from "../utils/search";

import { Event } from "../modules/events/event.model";
import { EventStatus } from "../modules/events/event.types";

import { Ticket } from "../tickets/ticket.model";
import { TicketStatus } from "../tickets/ticket.types";
import { getPlatformSettings } from "../modules/platform/platform.service";

import { Booking, BookingDocument } from "./booking.model";
import {
  BookingStatus,
  OPEN_HOLD_STATUSES,
  PaymentStatus,
  CreateBookingInput,
} from "./booking.types";
import { notifyUser } from "../notifications/notification.service";
import { createSupportTicket } from "../support/support.service";
import {
  applyCouponDiscount,
  validateCoupon,
} from "../customer/customer.service";
import { BookingIdempotency } from "./booking-idempotency.model";

export const createBooking = async (
  userId: string,
  input: CreateBookingInput,
  options: { idempotencyKey?: string } = {},
) => {
  if (!Types.ObjectId.isValid(userId)) {
    throw new Error("Invalid user ID");
  }

  if (!Types.ObjectId.isValid(input.eventId)) {
    throw new Error("Invalid event ID");
  }

  if (!input.items || !input.items.length) {
    throw new Error("At least one ticket is required");
  }

  const merged = new Map<string, number>();
  for (const item of input.items) {
    if (!Types.ObjectId.isValid(item.ticketId)) {
      throw new Error(`Invalid ticket ID: ${item.ticketId}`);
    }

    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new Error(`Invalid quantity for ticket: ${item.ticketId}`);
    }
    merged.set(item.ticketId, (merged.get(item.ticketId) ?? 0) + item.quantity);
  }
  const items = [...merged.entries()].map(([ticketId, quantity]) => ({ ticketId, quantity }));
  const requestHash = crypto
    .createHash("sha256")
    .update(JSON.stringify({
      eventId: input.eventId,
      items,
      couponCode: input.couponCode?.trim().toUpperCase() ?? null,
    }))
    .digest("hex");

  if (options.idempotencyKey) {
    const existingIdempotency = await BookingIdempotency.findOne({
      userId: new Types.ObjectId(userId),
      idempotencyKey: options.idempotencyKey,
    }).lean();
    if (existingIdempotency) {
      if (existingIdempotency.requestHash !== requestHash) {
        throw new Error("Idempotency key was reused with a different booking request");
      }
      if (existingIdempotency.expiresAt > new Date()) {
        const existingBooking = await Booking.findById(existingIdempotency.bookingId).lean();
        if (existingBooking) return existingBooking;
      }
    }
  }

  const session = await Booking.startSession();

  try {
    let createdBooking = null as unknown as BookingDocument | null;
    await session.withTransaction(async () => {

    const eventId = new Types.ObjectId(input.eventId);
    const customerId = new Types.ObjectId(userId);

    const event = await Event.findOne({
      _id: eventId,
      status: EventStatus.PUBLISHED,
    }).session(session);

    if (!event) {
      throw new Error("Event not found or not published");
    }

    const now = new Date();

    if (now >= event.endDate) {
      throw new Error("Event has already ended");
    }

    const requested = items.reduce((sum, item) => sum + item.quantity, 0);
    const reservedEvent = await Event.findOneAndUpdate(
      {
        _id: event._id,
        status: EventStatus.PUBLISHED,
        $expr: {
          $lte: [
            { $add: [{ $ifNull: ["$reservedQuantity", 0] }, requested] },
            "$capacity",
          ],
        },
      },
      { $inc: { reservedQuantity: requested } },
      { new: true, session },
    );
    if (!reservedEvent) {
      throw new Error("Event capacity exceeded");
    }

    const bookingItems: {
      ticketId: Types.ObjectId;
      ticketName: string;
      quantity: number;
      unitPrice: number;
      totalPrice: number;
    }[] = [];

    let subtotalAmount = 0;

    for (const item of items) {
      const ticketId = new Types.ObjectId(item.ticketId);

      const reservedTicket = await Ticket.findOneAndUpdate(
        {
          _id: ticketId,
          eventId: event._id,
          organizationId: event.organizationId,
          status: TicketStatus.ACTIVE,
          saleStartDate: {
            $lte: now,
          },
          saleEndDate: {
            $gte: now,
          },
          availableQuantity: {
            $gte: item.quantity,
          },
        },
        {
          $inc: {
            availableQuantity: -item.quantity,
            heldQuantity: item.quantity,
          },
        },
        {
          new: true,
          session,
        },
      );

      if (!reservedTicket) {
        throw new Error(
          `Ticket ${item.ticketId} is unavailable or insufficient quantity`,
        );
      }

      const itemTotal = reservedTicket.price * item.quantity;

      bookingItems.push({
        ticketId: reservedTicket._id,
        ticketName: reservedTicket.name,
        quantity: item.quantity,
        unitPrice: reservedTicket.price,
        totalPrice: itemTotal,
      });

      subtotalAmount += itemTotal;
    }

    let discountAmount = 0;
    let couponCode: string | undefined;
    let totalAmount = subtotalAmount;

    if (input.couponCode?.trim()) {
      const coupon = await validateCoupon(input.couponCode, {
        userId,
        organizationId: event.organizationId.toString(),
        totalAmount: subtotalAmount,
      });
      const pricing = applyCouponDiscount(subtotalAmount, coupon);
      discountAmount = pricing.discount;
      totalAmount = pricing.finalAmount;
      couponCode = coupon.code;
    }

    const bookingNumber = `BK-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

    const settings = await getPlatformSettings();
    const holdMinutes = settings?.bookingHoldMinutes ?? 15;
    const expiresAt = new Date(Date.now() + holdMinutes * 60 * 1000);

    const [booking] = await Booking.create(
      [
        {
          bookingNumber,
          userId: customerId,
          organizationId: event.organizationId,
          eventId: event._id,
          items: bookingItems,
          subtotalAmount,
          discountAmount,
          couponCode,
          totalAmount,
          idempotencyKey: options.idempotencyKey,
          status: BookingStatus.RESERVED,
          paymentStatus: PaymentStatus.PENDING,
          expiresAt,
        },
      ],
      {
        session,
      },
    );

    if (options.idempotencyKey) {
      await BookingIdempotency.create(
        [{
          userId: customerId,
          idempotencyKey: options.idempotencyKey,
          requestHash,
          bookingId: booking._id,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        }],
        { session },
      );
    }

    createdBooking = booking;
    }, {
      readConcern: { level: "snapshot" },
      writeConcern: { w: "majority" },
    });

    if (!createdBooking) throw new Error("Booking transaction did not create a hold");
    void notifyUser(userId, {
      title: "Booking hold created",
      body: `${createdBooking.bookingNumber} is reserved. Complete payment before it expires.`,
      type: "booking",
    });
    return createdBooking;
  } catch (error) {
    if (options.idempotencyKey) {
      const existingIdempotency = await BookingIdempotency.findOne({
        userId: new Types.ObjectId(userId),
        idempotencyKey: options.idempotencyKey,
        requestHash,
      }).lean();
      if (existingIdempotency) {
        const existingBooking = await Booking.findById(existingIdempotency.bookingId).lean();
        if (existingBooking) return existingBooking;
      }
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

export const expireStaleBookings = async () => {
  const due = await Booking.find({
    status: { $in: OPEN_HOLD_STATUSES },
    expiresAt: { $lte: new Date() },
  }).select("_id");

  let expired = 0;
  for (const row of due) {
    const session = await Booking.startSession();
    try {
      let expiredBooking = null as unknown as BookingDocument | null;
      await session.withTransaction(async () => {
        const booking = await Booking.findOne({
        _id: row._id,
        status: { $in: OPEN_HOLD_STATUSES },
        expiresAt: { $lte: new Date() },
      }).session(session);
      if (!booking) {
        return;
      }
      for (const item of booking.items) {
        const ticket = await Ticket.findOneAndUpdate(
          { _id: item.ticketId, eventId: booking.eventId },
          { $inc: { availableQuantity: item.quantity, heldQuantity: -item.quantity } },
          { new: true, session },
        );
        if (!ticket) {
          throw new Error(`Ticket not found: ${item.ticketId.toString()}`);
        }
      }
      await Event.updateOne(
        { _id: booking.eventId },
        { $inc: { reservedQuantity: -booking.items.reduce((sum, item) => sum + item.quantity, 0) } },
        { session },
      );
      booking.status = BookingStatus.EXPIRED;
      await booking.save({ session });
      expiredBooking = booking;
      }, {
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
      });
      if (expiredBooking) {
        void notifyUser(expiredBooking.userId.toString(), {
          title: "Booking hold expired",
          body: `${expiredBooking.bookingNumber} expired before payment. Inventory was released.`,
          type: "booking",
        });
        expired += 1;
      }
    } catch (error) {
      console.error("Failed to expire booking", row._id.toString(), error);
    } finally {
      await session.endSession();
    }
  }
  return expired;
};

export const listBookings = async (query: {
  organizationId?: string;
  page?: number;
  limit?: number;
  q?: string;
}) => {
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(50, Math.max(1, query.limit ?? 20));
  const filter: Record<string, unknown> = {};
  if (query.organizationId && Types.ObjectId.isValid(query.organizationId)) {
    filter.organizationId = new Types.ObjectId(query.organizationId);
  }
  if (query.q?.trim()) {
    const term = searchRegex(query.q);
    const [events, users] = await Promise.all([
      Event.find({
        title: term,
        ...(query.organizationId ? { organizationId: new Types.ObjectId(query.organizationId) } : {}),
      }).distinct("_id"),
      User.find({ $or: [{ email: term }, { name: term }] }).distinct("_id"),
    ]);
    const alternatives: Record<string, unknown>[] = [
      { bookingNumber: term },
      { status: term },
      { paymentStatus: term },
    ];
    if (Types.ObjectId.isValid(query.q)) alternatives.push({ _id: new Types.ObjectId(query.q) });
    if (events.length) alternatives.push({ eventId: { $in: events } });
    if (users.length) alternatives.push({ userId: { $in: users } });
    filter.$or = alternatives;
  }
  const [rows, total] = await Promise.all([
    Booking.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Booking.countDocuments(filter),
  ]);
  const eventIds = [...new Set(rows.map((row) => row.eventId.toString()))];
  const events = await Event.find({ _id: { $in: eventIds } }).select("title").lean();
  const titles = new Map(events.map((event) => [event._id.toString(), event.title]));
  const data = rows.map((row) => ({ ...row, eventTitle: titles.get(row.eventId.toString()) }));
  return {
    data,
    pagination: {
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit) || 1),
    },
  };
};

export const getEventRegistrations = async (
  eventId: string,
  organizationId?: string,
  query: { page?: number; limit?: number; q?: string } = {},
) => {
  if (!Types.ObjectId.isValid(eventId)) {
    throw new Error("Invalid event ID");
  }
  const event = await Event.findById(eventId).select("organizationId title");
  if (!event) throw new Error("Event not found");
  if (organizationId && event.organizationId.toString() !== organizationId) {
    throw new Error("Event not found");
  }
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(100, Math.max(1, query.limit ?? 50));
  const filter: Record<string, unknown> = {
    eventId: event._id,
    status: { $in: [...OPEN_HOLD_STATUSES, BookingStatus.CONFIRMED] },
  };
  if (query.q?.trim()) {
    const term = searchRegex(query.q);
    const alternatives: Record<string, unknown>[] = [
      { bookingNumber: term },
      { status: term },
      { paymentStatus: term },
    ];
    if (Types.ObjectId.isValid(query.q)) alternatives.push({ _id: new Types.ObjectId(query.q) });
    if (term.test(event.title)) alternatives.push({ eventId: event._id });
    const users = await User.find({ $or: [{ email: term }, { name: term }] }).distinct("_id");
    if (users.length) alternatives.push({ userId: { $in: users } });
    filter.$or = alternatives;
  }
  const [registrations, total] = await Promise.all([
    Booking.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Booking.countDocuments(filter),
  ]);
  return {
    eventId: event._id,
    title: event.title,
    registrations,
    pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
  };
};

export const getMyBookings = async (
  userId: string,
  query?: { page: number; limit: number; q?: string },
) => {
  if (!Types.ObjectId.isValid(userId)) {
    throw new Error("Invalid user ID");
  }

  await expireStaleBookings();

  const filter: Record<string, unknown> = { userId: new Types.ObjectId(userId) };
  if (query?.q?.trim()) {
    const term = searchRegex(query.q);
    const events = await Event.find({ title: term }).distinct("_id");
    const alternatives: Record<string, unknown>[] = [
      { bookingNumber: term },
      { status: term },
      { paymentStatus: term },
    ];
    if (Types.ObjectId.isValid(query.q)) alternatives.push({ _id: new Types.ObjectId(query.q) });
    if (events.length) alternatives.push({ eventId: { $in: events } });
    filter.$or = alternatives;
  }
  const bookingsQuery = Booking.find(filter)
    .sort({
      createdAt: -1,
    });

  if (!query) return bookingsQuery.lean();

  const [rows, total] = await Promise.all([
    bookingsQuery.skip((query.page - 1) * query.limit).limit(query.limit).lean(),
    Booking.countDocuments(filter),
  ]);
  const eventIds = [...new Set(rows.map((row) => row.eventId.toString()))];
  const events = await Event.find({ _id: { $in: eventIds } }).select("title").lean();
  const titles = new Map(events.map((event) => [event._id.toString(), event.title]));
  const data = rows.map((row) => ({ ...row, eventTitle: titles.get(row.eventId.toString()) }));

  return {
    data,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      pages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
};

export const getBookingForActor = async (
  bookingId: string,
  actor: { id: string; role: string; organizationId?: string },
) => {
  if (!Types.ObjectId.isValid(bookingId)) {
    throw new Error("Invalid booking ID");
  }
  if (actor.role === "super_admin") {
    const booking = await Booking.findById(bookingId).lean();
    if (!booking) throw new Error("Booking not found");
    return booking;
  }
  if (
    (actor.role === "organization_admin" || actor.role === "support_agent") &&
    actor.organizationId
  ) {
    const booking = await Booking.findOne({
      _id: new Types.ObjectId(bookingId),
      organizationId: new Types.ObjectId(actor.organizationId),
    }).lean();
    if (!booking) throw new Error("Booking not found");
    return booking;
  }
  if (actor.role === "support_agent") {
    throw new Error("Organization access required");
  }
  return getBookingById(bookingId, actor.id);
};

export const confirmBookingPayment = async (
  bookingId: string,
  paymentId: string,
): Promise<BookingDocument | null> => {
  if (!Types.ObjectId.isValid(bookingId)) throw new Error("Invalid booking ID");

  const session = await Booking.startSession();
  let confirmedBooking = null as unknown as BookingDocument | null;
  try {
    await session.withTransaction(async () => {
      const booking = await Booking.findOneAndUpdate(
        {
          _id: new Types.ObjectId(bookingId),
          status: { $in: OPEN_HOLD_STATUSES },
          expiresAt: { $gt: new Date() },
          paymentStatus: { $ne: PaymentStatus.SUCCESS },
        },
        {
          $set: {
            status: BookingStatus.CONFIRMED,
            paymentStatus: PaymentStatus.SUCCESS,
            paymentTransactionId: paymentId,
          },
        },
        { new: true, session, runValidators: true },
      );
      if (!booking) {
        throw Object.assign(new Error("Booking hold is expired, cancelled, or already confirmed"), {
          code: "INVALID_BOOKING_HOLD",
        });
      }

      const quantity = booking.items.reduce((sum, item) => sum + item.quantity, 0);
      for (const item of booking.items) {
        const ticket = await Ticket.findOneAndUpdate(
          {
            _id: item.ticketId,
            eventId: booking.eventId,
            heldQuantity: { $gte: item.quantity },
          },
          { $inc: { heldQuantity: -item.quantity, soldQuantity: item.quantity } },
          { new: true, session },
        );
        if (!ticket) throw new Error(`Cannot confirm ticket hold: ${item.ticketId.toString()}`);
      }

      await Event.updateOne(
        { _id: booking.eventId, reservedQuantity: { $gte: quantity } },
        { $inc: { reservedQuantity: -quantity, confirmedQuantity: quantity, registeredCount: quantity } },
        { session },
      );
      confirmedBooking = booking;
    }, {
      readConcern: { level: "snapshot" },
      writeConcern: { w: "majority" },
    });
    return confirmedBooking;
  } finally {
    await session.endSession();
  }
};

export const getBookingById = async (bookingId: string, userId: string) => {
  if (!Types.ObjectId.isValid(bookingId)) {
    throw new Error("Invalid booking ID");
  }

  if (!Types.ObjectId.isValid(userId)) {
    throw new Error("Invalid user ID");
  }

  const booking = await Booking.findOne({
    _id: new Types.ObjectId(bookingId),
    userId: new Types.ObjectId(userId),
  }).lean();

  if (!booking) {
    throw new Error("Booking not found");
  }

  return booking;
};

export const cancelBooking = async (bookingId: string, userId: string) => {
  if (!Types.ObjectId.isValid(bookingId)) {
    throw new Error("Invalid booking ID");
  }

  if (!Types.ObjectId.isValid(userId)) {
    throw new Error("Invalid user ID");
  }

  const session = await Booking.startSession();

  try {
    let cancelledBooking = null as unknown as BookingDocument | null;
    await session.withTransaction(async () => {

    const booking = await Booking.findOne({
      _id: new Types.ObjectId(bookingId),
      userId: new Types.ObjectId(userId),
    }).session(session);

    if (!booking) {
      throw new Error("Booking not found");
    }

    if (booking.status === BookingStatus.CANCELLED) {
      throw new Error("Booking is already cancelled");
    }

    if (booking.status === BookingStatus.FAILED) {
      throw new Error("Failed booking cannot be cancelled");
    }

    if (booking.status === BookingStatus.EXPIRED) {
      throw new Error("Booking has already expired");
    }

    if (
      booking.status === BookingStatus.CONFIRMED &&
      booking.paymentStatus === PaymentStatus.SUCCESS
    ) {
      throw new Error("Confirmed paid booking requires a refund");
    }

    if (!OPEN_HOLD_STATUSES.includes(booking.status)) {
      throw new Error("Booking cannot be cancelled");
    }

    for (const item of booking.items) {
      const ticket = await Ticket.findOneAndUpdate(
        {
          _id: item.ticketId,
          eventId: booking.eventId,
        },
        { $inc: { availableQuantity: item.quantity, heldQuantity: -item.quantity } },
        {
          new: true,
          session,
        },
      );

      if (!ticket) {
        throw new Error(`Ticket not found: ${item.ticketId.toString()}`);
      }
    }

    await Event.updateOne(
      { _id: booking.eventId },
      { $inc: { reservedQuantity: -booking.items.reduce((sum, item) => sum + item.quantity, 0) } },
      { session },
    );

    booking.status = BookingStatus.CANCELLED;

    await booking.save({
      session,
    });
    cancelledBooking = booking;
    }, {
      readConcern: { level: "snapshot" },
      writeConcern: { w: "majority" },
    });

    if (!cancelledBooking) throw new Error("Cancellation did not complete");
    void notifyUser(userId, {
      title: "Booking cancelled",
      body: `${cancelledBooking.bookingNumber} was cancelled and inventory was released.`,
      type: "booking",
    });

    return cancelledBooking;
  } catch (error) {
    throw error;
  } finally {
    await session.endSession();
  }
};

export const requestBookingRefund = async (
  bookingId: string,
  userId: string,
  reason: string,
) => {
  if (!Types.ObjectId.isValid(bookingId)) throw new Error("Invalid booking ID");
  if (!Types.ObjectId.isValid(userId)) throw new Error("Invalid user ID");

  const booking = await Booking.findOne({
    _id: new Types.ObjectId(bookingId),
    userId: new Types.ObjectId(userId),
  });
  if (!booking) throw new Error("Booking not found");
  if (
    booking.status !== BookingStatus.CONFIRMED ||
    booking.paymentStatus !== PaymentStatus.SUCCESS
  ) {
    throw new Error("Only confirmed paid bookings can request a refund");
  }

  const ticket = await createSupportTicket(
    {
      subject: `Refund request · ${booking.bookingNumber}`,
      description: reason,
      bookingId: booking._id.toString(),
    },
    {
      id: userId,
      role: UserRole.CUSTOMER,
      organizationId: booking.organizationId?.toString(),
    },
  );

  void notifyUser(userId, {
    title: "Refund request received",
    body: `We opened support ticket for ${booking.bookingNumber}. Our team will review your refund request.`,
    type: "payment",
  });

  return { booking, ticket };
};
