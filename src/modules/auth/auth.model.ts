import mongoose, { Document, Schema, model, Types } from "mongoose";
import { AccountStatus, UserRole } from "./auth.types";

export interface IUser extends Document {
  email: string;
  name?: string;
  phone?: string;
  password: string;
  isEmailVerified: boolean;
  accountStatus: AccountStatus;
  blockedReason?: string;
  blockedAt?: Date | null;
  authProvider: "local" | "google" | "linkedin";
  providerId?: string;
  role: UserRole;
  organizationId?: Types.ObjectId | null;
  assignedEventIds?: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

export interface IRefreshToken extends Document {
  userId: mongoose.Types.ObjectId;
  token: string;
  familyId: string;
  sessionId: string;
  replacedByTokenId?: mongoose.Types.ObjectId | null;
  revokedAt?: Date | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IOtp extends Document {
  userId: mongoose.Types.ObjectId;
  purpose: "login" | "verify";
  otp: string;
  expiresAt: Date;
  attempts: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface IOAuthState extends Document {
  state: string;
  provider: "google" | "linkedin";
  codeVerifier?: string;
  nonce?: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IOAuthCode extends Document {
  code: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IPasswordResetToken extends Document {
  userId: mongoose.Types.ObjectId;
  token: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const passwordResetTokenSchema = new Schema<IPasswordResetToken>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    token: {
      type: String,
      required: true,
      unique: true,
    },

    expiresAt: {
      type: Date,
      required: true,
      index: false,
    },
  },
  {
    timestamps: true,
  },
);

const userSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    name: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 30,
    },

    password: {
      type: String,
      required: function (this: { authProvider?: string }) {
        return !this.authProvider || this.authProvider === "local";
      },
      minlength: 8,
    },

    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    accountStatus: {
      type: String,
      enum: Object.values(AccountStatus),
      default: AccountStatus.ACTIVE,
      required: true,
      index: true,
    },
    blockedReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    blockedAt: {
      type: Date,
      default: null,
    },

    authProvider: {
      type: String,
      enum: ["local", "google", "linkedin"],
      default: "local",
    },

    role: {
      type: String,
      enum: Object.values(UserRole),
      default: UserRole.CUSTOMER,
      required: true,
    },

    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      default: null,
    },
    assignedEventIds: [{
      type: Schema.Types.ObjectId,
      ref: "Event",
    }],

    providerId: {
      type: String,
    },
  },
  {
    timestamps: true,
    autoIndex: false,
  },
);

userSchema.index(
  { authProvider: 1, providerId: 1 },
  {
    unique: true,
    partialFilterExpression: { providerId: { $type: "string" } },
    name: "authProvider_1_providerId_1",
  },
);
userSchema.index({ organizationId: 1, role: 1, createdAt: -1 });
userSchema.index({ name: 1 });
userSchema.index({ phone: 1 });

const refreshTokenSchema = new Schema<IRefreshToken>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    token: {
      type: String,
      required: true,
      unique: true,
    },
    familyId: {
      type: String,
      required: true,
      index: true,
    },
    sessionId: {
      type: String,
      required: true,
      index: true,
    },
    replacedByTokenId: {
      type: Schema.Types.ObjectId,
      ref: "RefreshToken",
      default: null,
    },
    revokedAt: {
      type: Date,
      default: null,
    },

    expiresAt: {
      type: Date,
      required: true,
      index: false,
    },
  },
  {
    timestamps: true,
  },
);

const otpSchema = new Schema<IOtp>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    otp: {
      type: String,
      required: true,
    },
    purpose: {
      type: String,
      enum: ["login", "verify"],
      required: true,
    },

    expiresAt: {
      type: Date,
      required: true,
      index: false,
    },

    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
  },
);

const oauthStateSchema = new Schema<IOAuthState>(
  {
    state: { type: String, required: true, unique: true, index: true },
    provider: {
      type: String,
      enum: ["google", "linkedin"],
      required: true,
    },
    codeVerifier: { type: String },
    nonce: { type: String },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

const oauthCodeSchema = new Schema<IOAuthCode>(
  {
    code: { type: String, required: true, unique: true, index: true },
    accessToken: { type: String, required: true },
    refreshToken: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
passwordResetTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
oauthStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
oauthCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
otpSchema.index({ userId: 1, purpose: 1 }, { unique: true });

export const Otp = mongoose.model<IOtp>("Otp", otpSchema);
export const RefreshToken = mongoose.model<IRefreshToken>(
  "RefreshToken",
  refreshTokenSchema,
);
export const PasswordResetToken = mongoose.model<IPasswordResetToken>(
  "PasswordResetToken",
  passwordResetTokenSchema,
);
const emailVerificationTokenSchema = new Schema<IPasswordResetToken>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    token: {
      type: String,
      required: true,
      unique: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: false,
    },
  },
  { timestamps: true },
);

export const EmailVerificationToken = mongoose.model<IPasswordResetToken>(
  "EmailVerificationToken",
  emailVerificationTokenSchema,
);
emailVerificationTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const OAuthState = mongoose.model<IOAuthState>("OAuthState", oauthStateSchema);
export const OAuthCode = mongoose.model<IOAuthCode>("OAuthCode", oauthCodeSchema);
export const User = mongoose.model<IUser>("User", userSchema);

export async function ensureUserIndexes(): Promise<void> {
  let indexes: Awaited<ReturnType<typeof User.collection.indexes>> = [];
  try {
    indexes = await User.collection.indexes();
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !("code" in error) ||
      (error as Error & { code?: number }).code !== 26
    ) {
      throw error;
    }
  }
  const providerIndex = indexes.find(
    (index) => index.name === "authProvider_1_providerId_1",
  );
  const providerIdFilter = providerIndex?.partialFilterExpression?.providerId;
  const hasExpectedProviderIndex =
    providerIndex?.unique === true &&
    typeof providerIdFilter === "object" &&
    providerIdFilter !== null &&
    "$type" in providerIdFilter &&
    providerIdFilter.$type === "string";

  if (providerIndex && !hasExpectedProviderIndex) {
    await User.collection.dropIndex(providerIndex.name!);
  }

  await User.createIndexes();
}
