import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authenticate } from "../../middleware/auth.middleware";

import {
  register,
  login,
  refreshAccessToken,
  logout,
  forgotPasswordController,
  resetPasswordController,
  generateOtpController,
  validateOtpController,
  requestLoginOtpController,
  loginWithOtpController,
  verifyEmailController,
  verifyEmailLinkController,
  googleLoginController,
  googleCallbackController,
  linkedinLoginController,
  linkedinCallbackController,
  getSessionController,
  exchangeOAuthCodeController,
  updateProfileController,
  changePasswordController,
} from "./auth.controller";

const router = Router();

const authLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});

router.post("/register", authLimiter, register);
router.post("/login", authLimiter, login);
router.post("/refresh-token", refreshAccessToken);
router.post("/refresh", refreshAccessToken);
router.post("/logout", authenticate, logout);
router.get("/session", authenticate, getSessionController);
router.patch("/profile", authenticate, updateProfileController);
router.post("/change-password", authenticate, changePasswordController);
router.post("/oauth/exchange", exchangeOAuthCodeController);
router.post("/forgot-password", forgotPasswordController);
router.post("/reset-password", resetPasswordController);
router.post("/generate-otp", generateOtpController);
router.post("/validate-otp", validateOtpController);
router.post("/otp/request", authLimiter, requestLoginOtpController);
router.post("/otp/login", authLimiter, loginWithOtpController);
router.get("/verify-email", verifyEmailLinkController);
router.post("/verify-email", verifyEmailController);
router.get("/google", googleLoginController);
router.get("/google/callback", googleCallbackController);
router.get("/linkedin", linkedinLoginController);
router.get("/linkedin/callback", linkedinCallbackController);

export default router;
