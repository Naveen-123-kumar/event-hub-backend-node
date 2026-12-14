import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware";
import { optionalAuthenticate } from "../middleware/optional-auth.middleware";
import {
  createReviewController,
  getPreferencesController,
  listRecentlyViewedController,
  listReviewsController,
  listWishlistController,
  toggleWishlistController,
  trackRecentlyViewedController,
  updateNotificationPreferencesController,
  validateCouponController,
} from "./customer.controller";

const router = Router();

router.get("/preferences", authenticate, getPreferencesController);
router.patch("/preferences/notifications", authenticate, updateNotificationPreferencesController);
router.get("/wishlist", authenticate, listWishlistController);
router.post("/wishlist/:eventId", authenticate, toggleWishlistController);
router.get("/recently-viewed", authenticate, listRecentlyViewedController);
router.post("/recently-viewed/:eventId", authenticate, trackRecentlyViewedController);
router.post("/reviews", authenticate, createReviewController);
router.get("/reviews/:eventId", optionalAuthenticate, listReviewsController);
router.post("/coupons/validate", authenticate, validateCouponController);

export default router;
