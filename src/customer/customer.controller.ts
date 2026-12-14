import { Request, Response } from "express";
import { z } from "zod";
import {
  createEventReview,
  getCustomerPreferences,
  listEventReviews,
  listRecentlyViewed,
  listWishlist,
  quoteCouponForUser,
  toggleWishlist,
  trackRecentlyViewed,
  updateNotificationPreferences,
} from "./customer.service";

export async function getPreferencesController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const data = await getCustomerPreferences(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not load preferences",
    });
  }
}

export async function updateNotificationPreferencesController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const prefs = z
      .object({
        booking: z.boolean().optional(),
        payment: z.boolean().optional(),
        event: z.boolean().optional(),
        marketing: z.boolean().optional(),
      })
      .parse(req.body);
    const data = await updateNotificationPreferences(req.user.id, prefs);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not update preferences",
    });
  }
}

export async function toggleWishlistController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const eventId = String(req.params.eventId);
    const data = await toggleWishlist(req.user.id, eventId);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not update wishlist",
    });
  }
}

export async function listWishlistController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const data = await listWishlist(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not load wishlist",
    });
  }
}

export async function trackRecentlyViewedController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const eventId = String(req.params.eventId);
    const data = await trackRecentlyViewed(req.user.id, eventId);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not track recently viewed",
    });
  }
}

export async function listRecentlyViewedController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const data = await listRecentlyViewed(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not load recently viewed",
    });
  }
}

export async function createReviewController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const input = z
      .object({
        eventId: z.string().regex(/^[0-9a-fA-F]{24}$/),
        rating: z.coerce.number().int().min(1).max(5),
        title: z.string().trim().max(120).optional(),
        body: z.string().trim().max(2000).optional(),
      })
      .parse(req.body);
    const data = await createEventReview(req.user.id, input);
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not save review",
    });
  }
}

export async function listReviewsController(req: Request, res: Response) {
  try {
    const eventId = String(req.params.eventId);
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;
    const result = await listEventReviews(eventId, page, limit);
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not load reviews",
    });
  }
}

export async function validateCouponController(req: Request, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required" });
    const input = z
      .object({
        code: z.string().trim().min(2).max(40),
        organizationId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
        totalAmount: z.coerce.number().min(0),
      })
      .parse(req.body);
    const data = await quoteCouponForUser(
      input.code,
      req.user.id,
      input.totalAmount,
      input.organizationId,
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Invalid coupon",
    });
  }
}
