import { Request, Response } from "express";
import {
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  generateOtpSchema,
  validateOtpSchema,
  loginOtpRequestSchema,
  loginOtpVerifySchema,
  verifyEmailSchema,
  updateProfileSchema,
  changePasswordSchema,
} from "./auth.validation";

import {
  registerUser,
  loginUser,
  forgotPassword,
  resetPassword,
  generateOtp,
  validateOtp,
  requestLoginOtp,
  loginWithOtp,
  verifyEmail,
  verifyEmailByToken,
  completeSocialLogin,
  updateOwnProfile,
  changeOwnPassword,
  getOwnProfile,
} from "./auth.service";

import {
  getLinkedInAuthUrl,
  getLinkedInAccessToken,
  getLinkedInUserInfo,
} from "./linkedin.service";

import jwt from "jsonwebtoken";
import crypto from "crypto";
import { OAuthCode, OAuthState, RefreshToken, User } from "./auth.model";
import { google } from "googleapis";
import { env } from "../../config/env";
import { generateAccessToken, generateRefreshToken } from "../../utils/jwt";
import { getGoogleAuthUrl } from "./google.service";

//Registration
export const register = async (req: Request, res: Response): Promise<void> => {
  try {
    const validatedData = registerSchema.parse(req.body);

    const user = await registerUser(validatedData);

    res.status(201).json({
      success: true,
      message: "User registered successfully. Check your email and click the verification link.",
      data: user,
    });
  } catch (error) {
    if (error instanceof Error) {
      res.status(400).json({
        success: false,
        message: error.message,
      });

      return;
    }

    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

//Login
export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    const validatedData = loginSchema.parse(req.body);

    const result = await loginUser(validatedData);

    res.status(200).json({
      success: true,
      message:
        "sessionAlreadyActive" in result && result.sessionAlreadyActive
          ? "Your session is already active. Redirecting you to the dashboard."
          : "emailOtpRequired" in result && result.emailOtpRequired
            ? "Enter the 6-digit OTP sent to your registered email"
            : "Login successful",
      data: result,
    });
  } catch (error) {
    if (error instanceof Error) {
      res.status(401).json({
        success: false,
        message: error.message,
      });

      return;
    }

    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

//Refresh access token
export const refreshAccessToken = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      res.status(401).json({
        success: false,
        message: "Refresh token is required",
      });

      return;
    }

    const tokenHash = crypto.createHash("sha256").update(refreshToken).digest("hex");
    const storedToken = await RefreshToken.findOne({
      token: tokenHash,
    });

    if (!storedToken) {
      res.status(401).json({
        success: false,
        message: "Invalid refresh token",
      });

      return;
    }

    if (storedToken.expiresAt < new Date()) {
      await RefreshToken.deleteOne({
        _id: storedToken._id,
      });

      res.status(401).json({
        success: false,
        message: "Refresh token expired",
      });

      return;
    }

    if (storedToken.revokedAt || storedToken.replacedByTokenId) {
      await RefreshToken.updateMany(
        { familyId: storedToken.familyId },
        { $set: { revokedAt: new Date() } },
      );
      res.status(401).json({
        success: false,
        message: "Refresh token reuse detected",
        code: "SESSION_REVOKED",
      });
      return;
    }

    const decoded = jwt.verify(refreshToken, env.jwtSecret) as {
      userId: string;
    };
    const user = await User.findById(decoded.userId);

    if (!user) {
      res.status(401).json({
        success: false,
        message: "User not found",
      });

      return;
    }
    if (user.accountStatus === "blocked") {
      res.status(401).json({
        success: false,
        message: "Account is blocked",
        code: "ACCOUNT_BLOCKED",
      });
      return;
    }

    const replacementRefreshToken = generateRefreshToken(decoded.userId);
    const replacement = await RefreshToken.create({
      userId: user._id,
      token: crypto
        .createHash("sha256")
        .update(replacementRefreshToken)
        .digest("hex"),
      familyId: storedToken.familyId,
      sessionId: storedToken.sessionId,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    storedToken.replacedByTokenId = replacement._id;
    await storedToken.save();

    const accessToken = generateAccessToken({
      userId: user._id.toString(),
      role: user.role,
      organizationId: user.organizationId?.toString(),
      sessionId: storedToken.sessionId,
    });
    res.status(200).json({
      success: true,
      message: "Access token refreshed successfully",
      data: {
        accessToken,
        refreshToken: replacementRefreshToken,
      },
    });
  } catch (error) {
    res.status(401).json({
      success: false,
      message: "Invalid refresh token",
    });
  }
};

export const getSessionController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  if (!req.user) {
    res.status(401).json({
      success: false,
      message: "Authentication required",
      code: "SESSION_EXPIRED",
    });
    return;
  }

  try {
    const profile = await getOwnProfile(req.user.id);
    res.status(200).json({
      success: true,
      data: profile,
    });
  } catch {
    res.status(200).json({
      success: true,
      data: {
        id: req.user.id,
        email: req.user.email,
        role: req.user.role,
        organizationId: req.user.organizationId,
      },
    });
  }
};

export const updateProfileController = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    const data = updateProfileSchema.parse(req.body);
    const profile = await updateOwnProfile(req.user.id, data);
    res.status(200).json({ success: true, data: profile });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not update profile",
    });
  }
};

export const changePasswordController = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    const data = changePasswordSchema.parse(req.body);
    await changeOwnPassword(req.user.id, data);
    res.status(200).json({ success: true, message: "Password updated" });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not change password",
    });
  }
};

export const exchangeOAuthCodeController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const code = typeof req.body?.code === "string" ? req.body.code : "";
  if (!code) {
    res.status(400).json({ success: false, message: "OAuth code is required" });
    return;
  }

  const codeHash = crypto.createHash("sha256").update(code).digest("hex");
  const exchange = await OAuthCode.findOneAndDelete({
    code: codeHash,
    expiresAt: { $gt: new Date() },
  });
  if (!exchange) {
    res.status(401).json({
      success: false,
      message: "OAuth code is invalid or expired",
    });
    return;
  }

  res.status(200).json({
    success: true,
    data: {
      accessToken: exchange.accessToken,
      refreshToken: exchange.refreshToken,
    },
  });
};

//Logout
export const logout = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Authentication required",
      });
      return;
    }

    await RefreshToken.deleteMany({ userId: req.user.id });

    res.status(200).json({
      success: true,
      message: "Logout successful",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

//Forgot password
export const forgotPasswordController = async (req: Request, res: Response) => {
  try {
    const data = forgotPasswordSchema.parse(req.body);

    await forgotPassword(data);

    return res.status(200).json({
      success: true,
      message:
        "If the email is registered, a password reset link has been sent.",
    });
  } catch (error) {
    if (error instanceof Error) {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Something went wrong",
    });
  }
};

//Reset password
export const resetPasswordController = async (req: Request, res: Response) => {
  try {
    const data = resetPasswordSchema.parse(req.body);

    await resetPassword(data);

    return res.status(200).json({
      success: true,
      message: "Password has been reset successfully.",
    });
  } catch (error) {
    if (error instanceof Error) {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Something went wrong",
    });
  }
};

export const requestLoginOtpController = async (req: Request, res: Response): Promise<void> => {
  try {
    const validatedData = loginOtpRequestSchema.parse(req.body);
    const result = await requestLoginOtp(validatedData);
    res.status(200).json({
      success: true,
      message: "Sign-in code sent",
      data: result,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Could not send a sign-in code",
    });
  }
};

export const loginWithOtpController = async (req: Request, res: Response): Promise<void> => {
  try {
    const validatedData = loginOtpVerifySchema.parse(req.body);
    const session = await loginWithOtp(validatedData);
    res.status(200).json({
      success: true,
      message: "Login successful",
      data: session,
    });
  } catch (error) {
    res.status(401).json({
      success: false,
      message: error instanceof Error ? error.message : "Invalid OTP",
    });
  }
};

//OTP generator
export const generateOtpController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const validatedData = generateOtpSchema.parse(req.body);

    const result = await generateOtp(validatedData);

    res.status(200).json({
      success: true,
      message: "OTP generated successfully",
      data: result,
    });
  } catch (error) {
    if (error instanceof Error) {
      res.status(400).json({
        success: false,
        message: error.message,
      });

      return;
    }

    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

//OTP validator
export const validateOtpController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const validatedData = validateOtpSchema.parse(req.body);

    const result = await validateOtp(validatedData);

    res.status(200).json({
      success: true,
      message: "OTP verified successfully",
      data: result,
    });
  } catch (error) {
    if (error instanceof Error) {
      res.status(400).json({
        success: false,
        message: error.message,
      });

      return;
    }

    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const verifyEmailLinkController = async (req: Request, res: Response): Promise<void> => {
  const token = typeof req.query.token === "string" ? req.query.token : "";
  const login = `${env.frontendUrl}/login`;
  if (!token) {
    res.redirect(`${env.frontendUrl}/verify-email?error=missing`);
    return;
  }
  try {
    await verifyEmailByToken(token);
    res.redirect(`${login}?verified=1`);
  } catch {
    res.redirect(`${env.frontendUrl}/verify-email?error=invalid`);
  }
};

//Email verification
export const verifyEmailController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const validatedData = verifyEmailSchema.parse(req.body);

    const result = await verifyEmail(validatedData);

    res.status(200).json({
      success: true,
      message: "Email verified successfully",
      data: result,
    });
  } catch (error) {
    if (error instanceof Error) {
      res.status(400).json({
        success: false,
        message: error.message,
      });

      return;
    }

    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

async function oauthFrontendRedirect(
  res: Response,
  tokens: { accessToken: string; refreshToken: string },
) {
  const code = crypto.randomBytes(32).toString("hex");
  await OAuthCode.create({
    code: crypto.createHash("sha256").update(code).digest("hex"),
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: new Date(Date.now() + 60_000),
  });
  const url = new URL("/oauth-success", env.frontendUrl);
  url.searchParams.set("code", code);
  return res.redirect(url.toString());
}

function oauthErrorRedirect(res: Response, message: string) {
  const url = new URL("/login", env.frontendUrl);
  url.searchParams.set("error", message);
  return res.redirect(url.toString());
}

//Google Auth 2.0
export const googleLoginController = async (_req: Request, res: Response) => {
  try {
    const state = crypto.randomBytes(32).toString("hex");
    const nonce = crypto.randomBytes(32).toString("hex");
    const codeVerifier = crypto.randomBytes(32).toString("base64url");
    const codeChallenge = crypto
      .createHash("sha256")
      .update(codeVerifier)
      .digest("base64url");
    await OAuthState.create({
      state,
      provider: "google",
      codeVerifier,
      nonce,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    const authUrl = getGoogleAuthUrl(state, nonce, codeChallenge);
    return res.redirect(authUrl);
  } catch (error) {
    return oauthErrorRedirect(
      res,
      error instanceof Error ? error.message : "Google OAuth is not configured",
    );
  }
};

export const googleCallbackController = async (req: Request, res: Response) => {
  try {
    if (typeof req.query.error === "string") {
      return oauthErrorRedirect(res, req.query.error);
    }

    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (!state) {
      return oauthErrorRedirect(res, "Invalid OAuth state");
    }
    const stateRecord = await OAuthState.findOneAndDelete({
      state,
      provider: "google",
      expiresAt: { $gt: new Date() },
    });
    if (!stateRecord) {
      return oauthErrorRedirect(res, "OAuth state is invalid or expired");
    }

    const { code } = req.query;

    if (!code || typeof code !== "string") {
      return oauthErrorRedirect(res, "Google authorization code is missing");
    }

    const oauth2Client = new google.auth.OAuth2(
      env.googleClientId,
      env.googleClientSecret,
      env.googleCallbackUrl,
    );

    const { tokens } = await oauth2Client.getToken({
      code,
      codeVerifier: stateRecord.codeVerifier,
    });

    oauth2Client.setCredentials(tokens);

    if (!tokens.id_token) {
      return oauthErrorRedirect(res, "Google did not return an ID token");
    }
    const ticket = await oauth2Client.verifyIdToken({
      idToken: tokens.id_token,
      audience: env.googleClientId,
    });
    const identity = ticket.getPayload();
    if (
      !identity?.sub ||
      !identity.email ||
      identity.email_verified !== true ||
      identity.nonce !== stateRecord.nonce
    ) {
      return oauthErrorRedirect(res, "Google identity validation failed");
    }

    const session = await completeSocialLogin({
      email: identity.email,
      provider: "google",
      providerId: identity.sub,
    });

    return await oauthFrontendRedirect(res, session);
  } catch (error) {
    console.error("Google authentication error:", error);
    return oauthErrorRedirect(res, "Google authentication failed");
  }
};

export const linkedinLoginController = async (_req: Request, res: Response) => {
  try {
    const state = crypto.randomBytes(32).toString("hex");
    await OAuthState.create({
      state,
      provider: "linkedin",
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    const authUrl = getLinkedInAuthUrl(state);
    return res.redirect(authUrl);
  } catch (error) {
    return oauthErrorRedirect(
      res,
      error instanceof Error ? error.message : "LinkedIn OAuth is not configured",
    );
  }
};

export const linkedinCallbackController = async (
  req: Request,
  res: Response,
) => {
  try {
    if (typeof req.query.error === "string") {
      return oauthErrorRedirect(res, req.query.error);
    }

    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (!state) {
      return oauthErrorRedirect(res, "Invalid OAuth state");
    }
    const stateRecord = await OAuthState.findOneAndDelete({
      state,
      provider: "linkedin",
      expiresAt: { $gt: new Date() },
    });
    if (!stateRecord) {
      return oauthErrorRedirect(res, "OAuth state is invalid or expired");
    }

    const { code } = req.query;

    if (!code || typeof code !== "string") {
      return oauthErrorRedirect(res, "LinkedIn authorization code is missing");
    }

    const linkedinAccessToken = await getLinkedInAccessToken(code);
    const linkedInUser = await getLinkedInUserInfo(linkedinAccessToken);

    if (
      !linkedInUser.sub ||
      !linkedInUser.email ||
      linkedInUser.email_verified !== true
    ) {
      return oauthErrorRedirect(
        res,
        "LinkedIn did not return an email and user id. Enable OpenID email scope.",
      );
    }

    const session = await completeSocialLogin({
      email: linkedInUser.email,
      provider: "linkedin",
      providerId: linkedInUser.sub,
    });

    return await oauthFrontendRedirect(res, session);
  } catch (error) {
    console.error("LinkedIn authentication error:", error);
    return oauthErrorRedirect(res, "LinkedIn authentication failed");
  }
};
