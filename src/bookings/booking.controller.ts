import { Request, Response } from "express";
import { UserRole } from "../modules/auth/auth.types";
import { z } from "zod";
import {
  createBooking,
  getBookingForActor,
  getMyBookings,
  cancelBooking,
  listBookings,
  requestBookingRefund,
} from "./booking.service";
import { createBookingSchema } from "./booking.schema";

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(120).optional(),
});

const refundSchema = z.object({
  reason: z.string().trim().min(10).max(2000),
});

export const createBookingController = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;

    if (!userId) {
      return res.status(401).json({
        message: "Unauthorized",
      });
    }

    const idempotencyKey = req.header("Idempotency-Key")?.trim();
    const input = createBookingSchema.parse(req.body);
    const booking = await createBooking(userId, input, {
      idempotencyKey: idempotencyKey || undefined,
    });

    return res.status(201).json({
      message: "Booking created successfully",
      data: booking,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to create booking";
    const isTxn =
      message.includes("replica set") ||
      message.includes("Transaction numbers are only allowed");
    return res.status(isTxn ? 503 : 400).json({
      message: isTxn
        ? "Ticket holds require MongoDB replica set mode. Start the local replica set and set MONGO_URI with ?replicaSet=rs0."
        : message,
    });
  }
};

export const getMyBookingsController = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;

    if (!userId) {
      return res.status(401).json({
        message: "Unauthorized",
      });
    }

    const hasQuery = ["page", "limit", "q"].some((key) => req.query[key] !== undefined);
    const query = hasQuery ? listQuerySchema.parse(req.query) : undefined;
    const bookings = await getMyBookings(userId, query);

    return res.status(200).json({
      message: "Bookings fetched successfully",
      ...(Array.isArray(bookings) ? { data: bookings } : bookings),
    });
  } catch (error) {
    return res.status(400).json({
      message:
        error instanceof Error ? error.message : "Failed to fetch bookings",
    });
  }
};

export const listBookingsController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    const scoped = req.user.role === UserRole.SUPER_ADMIN ? undefined : req.user.organizationId;
    if (!scoped && req.user.role !== UserRole.SUPER_ADMIN) {
      return res.status(403).json({ success: false, message: "Organization access required" });
    }
    const query = listQuerySchema.parse(req.query);
    const result = await listBookings({
      organizationId: scoped,
      ...query,
    });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to fetch bookings",
    });
  }
};

export const getBookingByIdController = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;

    if (!userId) {
      return res.status(401).json({
        message: "Unauthorized",
      });
    }

    const { bookingId } = req.params;

    if (typeof bookingId !== "string") {
      return res.status(400).json({
        message: "Invalid booking ID",
      });
    }

    if (!req.user) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    const booking = await getBookingForActor(bookingId, req.user);

    return res.status(200).json({
      message: "Booking fetched successfully",
      data: booking,
    });
  } catch (error) {
    return res.status(400).json({
      message:
        error instanceof Error ? error.message : "Failed to fetch booking",
    });
  }
};

export const cancelBookingController = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;

    if (!userId) {
      return res.status(401).json({
        message: "Unauthorized",
      });
    }

    const { bookingId } = req.params;

    if (typeof bookingId !== "string") {
      return res.status(400).json({
        message: "Invalid booking ID",
      });
    }

    const booking = await cancelBooking(bookingId, userId);
    return res.status(200).json({
      message: "Booking cancelled successfully",
      data: booking,
    });
  } catch (error) {
    return res.status(400).json({
      message:
        error instanceof Error ? error.message : "Failed to cancel booking",
    });
  }
};

export const requestBookingRefundController = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    const { bookingId } = req.params;
    if (typeof bookingId !== "string") {
      return res.status(400).json({ success: false, message: "Invalid booking ID" });
    }
    const { reason } = refundSchema.parse(req.body);
    const result = await requestBookingRefund(bookingId, userId, reason);
    return res.status(201).json({
      success: true,
      message: "Refund request submitted",
      data: result,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to request refund",
    });
  }
};
