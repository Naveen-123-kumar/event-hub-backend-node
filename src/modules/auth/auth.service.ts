import bcrypt from "bcrypt";
import crypto from "crypto";
import {
  User,
  PasswordResetToken,
  Otp,
  EmailVerificationToken,
  RefreshToken,
  type IUser,
} from "./auth.model";
import {
  RegisterInput,
  LoginInput,
  LoginOtpRequestInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  GenerateOtpInput,
  ValidateOtpInput,
  VerifyEmailInput,
} from "./auth.validation";
import { generateAccessToken, generateRefreshToken } from "../../utils/jwt";
import {
  sendPasswordResetEmail,
  sendVerificationOtpEmail,
  sendLoginOtpEmail,
  sendEmailVerificationLink,
} from "../services/email.service";
import { env } from "../../config/env";
import { AccountStatus, UserRole } from "./auth.types";

function hashToken(raw: string) {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function hashOtp(raw: string) {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export const registerUser = async (data: RegisterInput) => {
  const { email, password } = data;
  const existingUser = await User.findOne({ email });

  if (existingUser) {
    throw new Error("Email already registered");
  }

  const hashedPassword = await bcrypt.hash(password, 12);

  const user = await User.create({
    email,
    password: hashedPassword,
    isEmailVerified: false,
    role: UserRole.CUSTOMER,
  });

  try {
    await sendEmailVerificationForUser(user._id.toString(), user.email);
  } catch (error) {
    console.error("Verification email failed", error);
    await User.deleteOne({ _id: user._id });
    const detail = error instanceof Error ? error.message : "unknown SMTP error";
    throw new Error(`Could not send verification email (${detail})`);
  }

  return {
    id: user._id,
    email: user.email,
    role: user.role,
    isEmailVerified: user.isEmailVerified,
    createdAt: user.createdAt,
  };
};

export const sendEmailVerificationForUser = async (userId: string, email: string) => {
  await EmailVerificationToken.deleteMany({ userId });
  const rawToken = crypto.randomBytes(32).toString("hex");
  await EmailVerificationToken.create({
    userId,
    token: hashToken(rawToken),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });
  const verifyUrl = `${env.frontendUrl}/verify-email?token=${rawToken}`;
  await sendEmailVerificationLink(email, verifyUrl);
  return verifyUrl;
};

const RESEND_AFTER_SECONDS = 50;
const otpSendLocks = new Map<string, Promise<unknown>>();

export const loginUser = async (data: LoginInput) => {
  const email = data.email.toLowerCase().trim();
  const user = await User.findOne({ email });

  if (!user) {
    throw new Error("Invalid email or password");
  }

  const isPasswordValid = await bcrypt.compare(data.password, user.password);

  if (!isPasswordValid) {
    throw new Error("Invalid email or password");
  }

  if (user.accountStatus === AccountStatus.BLOCKED) {
    throw new Error("Account is blocked");
  }
  if (!user.isEmailVerified) {
    throw new Error("Email yet to be verified");
  }

  // Password OK → email-only 6-digit OTP. Existing sessions never bypass password/MFA.
  const challenge = await storeAndSendOtp(user, "login");
  return {
    emailOtpRequired: true as const,
    email: user.email,
    ...challenge,
  };
};

async function issueSession(user: IUser) {
  const userId = user._id;
  const refreshToken = generateRefreshToken(userId.toString());
  const familyId = crypto.randomUUID();
  const sessionId = crypto.randomUUID();
  const storedToken = await RefreshToken.create({
    userId,
    token: hashToken(refreshToken),
    familyId,
    sessionId,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });

  const accessToken = generateAccessToken({
    userId: userId.toString(),
    role: user.role,
    organizationId: user.organizationId?.toString(),
    sessionId: storedToken.sessionId,
  });

  return {
    accessToken,
    refreshToken,
  };
}

async function storeAndSendOtp(user: IUser, purpose: "verify" | "login") {
  const userId = user._id.toString();
  const existingLock = otpSendLocks.get(userId);
  if (existingLock) {
    return existingLock as Promise<{
      expiresAt: Date;
      resendAfterSeconds: number;
    }>;
  }

  const operation = (async () => {
    const now = new Date();
    const existingOtp = await Otp.findOne({
      userId: user._id,
      purpose,
    });

    if (
      existingOtp &&
      existingOtp.expiresAt > now &&
      existingOtp.updatedAt &&
      now.getTime() - existingOtp.updatedAt.getTime() < RESEND_AFTER_SECONDS * 1000
    ) {
      return {
        expiresAt: existingOtp.expiresAt,
        resendAfterSeconds: Math.max(
          1,
          RESEND_AFTER_SECONDS -
            Math.floor((now.getTime() - existingOtp.updatedAt.getTime()) / 1000),
        ),
      };
    }

    await Otp.deleteMany({ userId: user._id, purpose });

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await Otp.create({
      userId: user._id,
      purpose,
      otp: hashOtp(otp),
      expiresAt,
      attempts: 0,
    });

    try {
      if (purpose === "login") {
        await sendLoginOtpEmail(user.email, otp);
      } else {
        await sendVerificationOtpEmail(user.email, otp);
      }
    } catch (error) {
      console.error("OTP email failed", error);
      await Otp.deleteMany({ userId: user._id, purpose });
      const detail = error instanceof Error ? error.message : "unknown SMTP error";
      throw new Error(`Could not send OTP email (${detail})`);
    }

    return {
      expiresAt,
      resendAfterSeconds: RESEND_AFTER_SECONDS,
    };
  })();

  otpSendLocks.set(userId, operation);
  try {
    return await operation;
  } finally {
    otpSendLocks.delete(userId);
  }
}

export const forgotPassword = async (
  data: ForgotPasswordInput,
): Promise<void> => {
  const { email } = data;

  const user = await User.findOne({
    email,
  });

  if (!user) {
    return;
  }

  await PasswordResetToken.deleteMany({
    userId: user._id,
  });

  const resetToken = crypto.randomBytes(32).toString("hex");
  const hashedToken = hashToken(resetToken);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

  await PasswordResetToken.create({
    userId: user._id,
    token: hashedToken,
    expiresAt,
  });

  const resetUrl = `${env.frontendUrl}/reset-password?token=${resetToken}`;
  await sendPasswordResetEmail(user.email, resetUrl);
};

export const resetPassword = async (
  data: ResetPasswordInput,
): Promise<void> => {
  const { token, password } = data;

  // Hash the token received from frontend
  const hashedToken = crypto.createHash("sha256").update(token).digest("hex");

  // Find reset token
  const resetToken = await PasswordResetToken.findOne({
    token: hashedToken,
  });
  if (!resetToken) {
    throw new Error("Invalid or expired reset token");
  }

  // Check expiry
  if (resetToken.expiresAt < new Date()) {
    await PasswordResetToken.deleteOne({
      _id: resetToken._id,
    });

    throw new Error("Reset token has expired");
  }

  // Hash new password
  const hashedPassword = await bcrypt.hash(password, 12);

  // Update user password
  await User.findByIdAndUpdate(resetToken.userId, {
    password: hashedPassword,
  });

  // Delete token so it cannot be reused
  await PasswordResetToken.deleteOne({
    _id: resetToken._id,
  });
};

export const generateOtp = async (data: GenerateOtpInput) => {
  const { email } = data;

  const user = await User.findOne({ email });

  if (!user) {
    throw new Error("User not found");
  }

  return storeAndSendOtp(user, "verify");
};

export const requestLoginOtp = async (data: LoginOtpRequestInput) => {
  const email = data.email.toLowerCase().trim();
  const user = await User.findOne({ email });

  if (!user) {
    throw new Error("No account for that email");
  }

  if (user.accountStatus === AccountStatus.BLOCKED) {
    throw new Error("Account is blocked");
  }
  if (!user.isEmailVerified) {
    throw new Error("Email yet to be verified");
  }

  const isPasswordValid = await bcrypt.compare(data.password, user.password);
  if (!isPasswordValid) {
    throw new Error("Invalid email or password");
  }

  const challenge = await storeAndSendOtp(user, "login");
  return {
    emailOtpRequired: true as const,
    email: user.email,
    ...challenge,
  };
};

export const loginWithOtp = async (data: ValidateOtpInput) => {
  const email = data.email.toLowerCase().trim();
  const user = await User.findOne({ email });

  if (!user) {
    throw new Error("Invalid OTP");
  }

  if (user.accountStatus === AccountStatus.BLOCKED) {
    throw new Error("Account is blocked");
  }
  if (!user.isEmailVerified) {
    throw new Error("Email yet to be verified");
  }

  if (!data.password) {
    throw new Error("Password is required");
  }
  const isPasswordValid = await bcrypt.compare(data.password, user.password);
  if (!isPasswordValid) {
    throw new Error("Invalid email or password");
  }

  await validateOtp({ ...data, email });
  return issueSession(user);
};

export const validateOtp = async (data: ValidateOtpInput) => {
  const email = data.email.toLowerCase().trim();
  const otp = data.otp;
  const purpose = data.password ? "login" : "verify";

  const user = await User.findOne({ email });

  if (!user) {
    throw new Error("Invalid OTP");
  }

  const storedOtp = await Otp.findOne({
    userId: user._id,
    purpose,
  });

  if (!storedOtp) {
    throw new Error("Invalid or expired OTP");
  }

  // Check expiry
  if (storedOtp.expiresAt < new Date()) {
    await Otp.deleteOne({
      _id: storedOtp._id,
    });

    throw new Error("OTP has expired");
  }

  // Check maximum attempts
  const MAX_ATTEMPTS = 5;

  if (storedOtp.attempts >= MAX_ATTEMPTS) {
    await Otp.deleteOne({
      _id: storedOtp._id,
    });

    throw new Error("Maximum OTP attempts exceeded");
  }

  // Check OTP
  if (storedOtp.otp !== hashOtp(otp)) {
    storedOtp.attempts += 1;

    await storedOtp.save();

    const remainingAttempts = MAX_ATTEMPTS - storedOtp.attempts;

    if (remainingAttempts <= 0) {
      await Otp.deleteOne({
        _id: storedOtp._id,
      });

      throw new Error("Maximum OTP attempts exceeded");
    }

    throw new Error(`Invalid OTP. ${remainingAttempts} attempts remaining`);
  }

  // Correct OTP
  await Otp.deleteOne({
    _id: storedOtp._id,
  });

  return {
    userId: user._id,
    verified: true,
  };
};

export const verifyEmailByToken = async (token: string) => {
  const hashedToken = hashToken(token);
  const stored = await EmailVerificationToken.findOne({ token: hashedToken });
  if (!stored) {
    throw new Error("Invalid or expired verification link");
  }
  if (stored.expiresAt < new Date()) {
    await EmailVerificationToken.deleteOne({ _id: stored._id });
    throw new Error("Verification link has expired");
  }

  const user = await User.findById(stored.userId);
  if (!user) {
    throw new Error("User not found");
  }

  user.isEmailVerified = true;
  await user.save();
  await EmailVerificationToken.deleteOne({ _id: stored._id });

  return {
    userId: user._id,
    email: user.email,
    isEmailVerified: true,
  };
};

export const verifyEmail = async (data: VerifyEmailInput) => {
  if (data.token) {
    return verifyEmailByToken(data.token);
  }

  const { email, otp } = data;
  if (!email || !otp) {
    throw new Error("Provide a verification token or email and OTP");
  }

  const user = await User.findOne({ email });

  if (!user) {
    throw new Error("Invalid Email or OTP");
  }

  if (user.isEmailVerified) {
    throw new Error("Email is already verified");
  }

  const storedOtp = await Otp.findOne({
    userId: user._id,
    purpose: "verify",
  });

  if (!storedOtp) {
    throw new Error("Invalid or expired OTP");
  }

  if (storedOtp.expiresAt < new Date()) {
    await Otp.deleteOne({
      _id: storedOtp._id,
    });

    throw new Error("OTP has expired");
  }

  const MAX_ATTEMPTS = 5;

  if (storedOtp.attempts >= MAX_ATTEMPTS) {
    await Otp.deleteOne({
      _id: storedOtp._id,
    });

    throw new Error("Maximum OTP attempts exceeded");
  }

  if (storedOtp.otp !== hashOtp(otp)) {
    storedOtp.attempts += 1;

    await storedOtp.save();

    const remainingAttempts = MAX_ATTEMPTS - storedOtp.attempts;

    if (remainingAttempts <= 0) {
      await Otp.deleteOne({
        _id: storedOtp._id,
      });

      throw new Error("Maximum OTP attempts exceeded");
    }

    throw new Error(`Invalid OTP. ${remainingAttempts} attempts remaining`);
  }

  user.isEmailVerified = true;

  await user.save();

  await Otp.deleteOne({
    _id: storedOtp._id,
  });

  return {
    userId: user._id,
    email: user.email,
    isEmailVerified: user.isEmailVerified,
  };
};

export const completeSocialLogin = async (input: {
  email: string;
  provider: "google" | "linkedin";
  providerId: string;
}) => {
  const email = input.email.toLowerCase().trim();
  let user = await User.findOne({ email });

  if (!user) {
    const placeholderPassword = await bcrypt.hash(
      crypto.randomBytes(32).toString("hex"),
      12,
    );
    user = await User.create({
      email,
      password: placeholderPassword,
      isEmailVerified: true,
      authProvider: input.provider,
      providerId: input.providerId,
      role: UserRole.CUSTOMER,
    });
  } else {
    if (user.accountStatus === AccountStatus.BLOCKED) {
      throw new Error("Account is blocked");
    }
    if (user.providerId && user.providerId !== input.providerId) {
      throw new Error("Email is linked to a different OAuth account");
    }
    if (!user.providerId) {
      user.providerId = input.providerId;
      user.authProvider = input.provider;
    }
    user.isEmailVerified = true;
    await user.save();
  }

  const session = await issueSession(user);
  return { ...session, email: user.email };
};

export const updateOwnProfile = async (
  userId: string,
  data: { name?: string; phone?: string | null },
) => {
  const user = await User.findById(userId);
  if (!user) throw new Error("User not found");
  if (data.name !== undefined) user.name = data.name.trim();
  if (data.phone !== undefined) {
    user.phone = data.phone?.trim() ? data.phone.trim() : undefined;
  }
  await user.save();
  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    phone: user.phone,
    role: user.role,
    organizationId: user.organizationId?.toString(),
    isEmailVerified: user.isEmailVerified,
  };
};

export const changeOwnPassword = async (
  userId: string,
  data: { currentPassword: string; newPassword: string },
) => {
  const user = await User.findById(userId);
  if (!user) throw new Error("User not found");
  if (user.authProvider !== "local") {
    throw new Error("Password change is only available for email accounts");
  }
  const valid = await bcrypt.compare(data.currentPassword, user.password);
  if (!valid) throw new Error("Current password is incorrect");
  user.password = await bcrypt.hash(data.newPassword, 12);
  await user.save();
  return { success: true };
};

export const getOwnProfile = async (userId: string) => {
  const user = await User.findById(userId).select("-password -providerId");
  if (!user) throw new Error("User not found");
  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    phone: user.phone,
    role: user.role,
    organizationId: user.organizationId?.toString(),
    isEmailVerified: user.isEmailVerified,
    accountStatus: user.accountStatus,
    createdAt: user.createdAt,
  };
};
