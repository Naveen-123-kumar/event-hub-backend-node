import { Request, Response } from "express";
import { UserRole } from "../modules/auth/auth.types";
import {
  createBooking,
  getBookingForActor,
  getMyBookings,
  cancelBooking,
  listBookings,
} from "./booking.service";

export const createBookingController = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;

    if (!userId) {
      return res.status(401).json({
        message: "Unauthorized",
      });
    }

    const booking = await createBooking(userId, req.body);

    return res.status(201).json({
      message: "Booking created successfully",
      data: booking,
    });
  } catch (error) {
    return res.status(400).json({
      message:
        error instanceof Error ? error.message : "Failed to create booking",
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

    const bookings = await getMyBookings(userId);

    return res.status(200).json({
      message: "Bookings fetched successfully",
      data: bookings,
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
    const scoped =
      req.user.role === UserRole.SUPER_ADMIN || req.user.role === UserRole.SUPPORT_AGENT
        ? undefined
        : req.user.organizationId;
    if (!scoped && req.user.role !== UserRole.SUPER_ADMIN && req.user.role !== UserRole.SUPPORT_AGENT) {
      return res.status(403).json({ success: false, message: "Organization access required" });
    }
    const result = await listBookings({
      organizationId: scoped,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 20,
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
