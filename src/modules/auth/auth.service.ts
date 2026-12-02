import bcrypt from "bcrypt";
import crypto from "crypto";
import { User, PasswordResetToken, Otp, EmailVerificationToken, RefreshToken } from "./auth.model";
import {
  RegisterInput,
  LoginInput,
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
import { UserRole } from "./auth.types";

function hashToken(raw: string) {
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
  console.log("VERIFY EMAIL URL:", verifyUrl);
  await sendEmailVerificationLink(email, verifyUrl);
  return verifyUrl;
};

export const loginUser = async (data: LoginInput) => {
  const { email, password } = data;

  const user = await User.findOne({ email });

  if (!user) {
    throw new Error("Invalid email or password");
  }

  const isPasswordValid = await bcrypt.compare(password, user.password);

  if (!isPasswordValid) {
    throw new Error("Invalid email or password");
  }

  // Verify email before allowing login
  if (!user.isEmailVerified) {
    throw new Error("Email yet to be verified");
  }

  return issueSession(user);
};

async function issueSession(user: {
  _id: { toString(): string };
  role: UserRole;
  organizationId?: { toString(): string } | null;
}) {
  const accessToken = generateAccessToken({
    userId: user._id.toString(),
    role: user.role,
    organizationId: user.organizationId?.toString(),
  });

  const refreshToken = generateRefreshToken(user._id.toString());

  await RefreshToken.create({
    userId: user._id,
    token: refreshToken,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });

  return {
    accessToken,
    refreshToken,
  };
}

async function storeAndSendOtp(
  user: { _id: unknown; email: string },
  purpose: "verify" | "login",
) {
  await Otp.deleteMany({ userId: user._id });

  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

  await Otp.create({
    userId: user._id,
    otp,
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
  }

  console.log(`OTP for ${user.email}: ${otp}`);
  return { expiresAt };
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
  console.log("RESET URL:", resetUrl);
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

export const requestLoginOtp = async (data: GenerateOtpInput) => {
  const user = await User.findOne({ email: data.email });

  if (!user) {
    throw new Error("No account for that email");
  }

  if (!user.isEmailVerified) {
    throw new Error("Email yet to be verified");
  }

  return storeAndSendOtp(user, "login");
};

export const loginWithOtp = async (data: ValidateOtpInput) => {
  const user = await User.findOne({ email: data.email });

  if (!user) {
    throw new Error("Invalid OTP");
  }

  if (!user.isEmailVerified) {
    throw new Error("Email yet to be verified");
  }

  await validateOtp(data);
  return issueSession(user);
};

export const validateOtp = async (data: ValidateOtpInput) => {
  const { email, otp } = data;

  const user = await User.findOne({ email });

  if (!user) {
    throw new Error("Invalid OTP");
  }

  const storedOtp = await Otp.findOne({
    userId: user._id,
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
  if (storedOtp.otp !== otp) {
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

  if (storedOtp.otp !== otp) {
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
    if (!user.providerId) {
      user.providerId = input.providerId;
      user.authProvider = input.provider;
    }
    user.isEmailVerified = true;
    await user.save();
  }

  const accessToken = generateAccessToken({
    userId: user._id.toString(),
    role: user.role,
    organizationId: user.organizationId?.toString(),
  });
  const refreshToken = generateRefreshToken(user._id.toString());

  await RefreshToken.create({
    userId: user._id,
    token: refreshToken,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });

  return { accessToken, refreshToken, email: user.email };
};
