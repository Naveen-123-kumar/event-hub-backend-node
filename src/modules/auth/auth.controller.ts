import { Request, Response } from "express";
import {
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  generateOtpSchema,
  validateOtpSchema,
  verifyEmailSchema,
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
} from "./auth.service";

import {
  getLinkedInAuthUrl,
  getLinkedInAccessToken,
  getLinkedInUserInfo,
} from "./linkedin.service";

import jwt from "jsonwebtoken";
import { RefreshToken, User } from "./auth.model";
import { google } from "googleapis";
import { env } from "../../config/env";
import { generateAccessToken } from "../../utils/jwt";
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

    const storedToken = await RefreshToken.findOne({
      token: refreshToken,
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

    const accessToken = generateAccessToken({
      userId: user._id.toString(),
      role: user.role,
      organizationId: user.organizationId?.toString(),
      sessionId: storedToken._id.toString(),
    });
    res.status(200).json({
      success: true,
      message: "Access token refreshed successfully",
      data: {
        accessToken,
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

  res.status(200).json({
    success: true,
    data: {
      id: req.user.id,
      email: req.user.email,
      role: req.user.role,
      organizationId: req.user.organizationId,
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
    const validatedData = generateOtpSchema.parse(req.body);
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
    const validatedData = validateOtpSchema.parse(req.body);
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

function oauthFrontendRedirect(
  res: Response,
  tokens: { accessToken: string; refreshToken: string },
) {
  const url = new URL("/oauth-success", env.frontendUrl);
  url.searchParams.set("token", tokens.accessToken);
  url.searchParams.set("refresh", tokens.refreshToken);
  return res.redirect(url.toString());
}

function oauthErrorRedirect(res: Response, message: string) {
  const url = new URL("/login", env.frontendUrl);
  url.searchParams.set("error", message);
  return res.redirect(url.toString());
}

//Google Auth 2.0
export const googleLoginController = (_req: Request, res: Response) => {
  try {
    const authUrl = getGoogleAuthUrl();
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

    const { code } = req.query;

    if (!code || typeof code !== "string") {
      return oauthErrorRedirect(res, "Google authorization code is missing");
    }

    const oauth2Client = new google.auth.OAuth2(
      env.googleClientId,
      env.googleClientSecret,
      env.googleCallbackUrl,
    );

    const { tokens } = await oauth2Client.getToken(code);

    oauth2Client.setCredentials(tokens);

    const oauth2 = google.oauth2({
      auth: oauth2Client,
      version: "v2",
    });

    const { data } = await oauth2.userinfo.get();

    if (!data.email || !data.id) {
      return oauthErrorRedirect(res, "Google did not return an email and user id");
    }

    const session = await completeSocialLogin({
      email: data.email,
      provider: "google",
      providerId: data.id,
    });

    return oauthFrontendRedirect(res, session);
  } catch (error) {
    console.error("Google authentication error:", error);
    return oauthErrorRedirect(res, "Google authentication failed");
  }
};

export const linkedinLoginController = (_req: Request, res: Response) => {
  try {
    const authUrl = getLinkedInAuthUrl();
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

    const { code } = req.query;

    if (!code || typeof code !== "string") {
      return oauthErrorRedirect(res, "LinkedIn authorization code is missing");
    }

    const linkedinAccessToken = await getLinkedInAccessToken(code);
    const linkedInUser = await getLinkedInUserInfo(linkedinAccessToken);

    if (!linkedInUser.sub || !linkedInUser.email) {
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

    return oauthFrontendRedirect(res, session);
  } catch (error) {
    console.error("LinkedIn authentication error:", error);
    return oauthErrorRedirect(res, "LinkedIn authentication failed");
  }
};
