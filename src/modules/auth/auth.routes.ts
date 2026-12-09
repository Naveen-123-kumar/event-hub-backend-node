import { Router } from "express";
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
} from "./auth.controller";

const router = Router();

router.post("/register", register);
router.post("/login", login);
router.post("/refresh-token", refreshAccessToken);
router.post("/refresh", refreshAccessToken);
router.post("/logout", authenticate, logout);
router.get("/session", authenticate, getSessionController);
router.post("/forgot-password", forgotPasswordController);
router.post("/reset-password", resetPasswordController);
router.post("/generate-otp", generateOtpController);
router.post("/validate-otp", validateOtpController);
router.post("/otp/request", requestLoginOtpController);
router.post("/otp/login", loginWithOtpController);
router.get("/verify-email", verifyEmailLinkController);
router.post("/verify-email", verifyEmailController);
router.get("/google", googleLoginController);
router.get("/google/callback", googleCallbackController);
router.get("/linkedin", linkedinLoginController);
router.get("/linkedin/callback", linkedinCallbackController);

export default router;
