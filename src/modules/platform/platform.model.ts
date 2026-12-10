import { Document, model, Schema } from "mongoose";

export interface IPlatformSettings extends Document {
  key: "platform";
  bookingHoldMinutes: number;
  commissionRateBps: number;
  notificationsEnabled: boolean;
  supportEmail?: string;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const platformSettingsSchema = new Schema<IPlatformSettings>(
  {
    key: { type: String, enum: ["platform"], unique: true, required: true },
    bookingHoldMinutes: { type: Number, min: 1, max: 120, default: 15 },
    commissionRateBps: { type: Number, min: 0, max: 10000, default: 0 },
    notificationsEnabled: { type: Boolean, default: true },
    supportEmail: { type: String, trim: true, lowercase: true, maxlength: 254 },
    updatedBy: { type: String, ref: "User" },
  },
  { timestamps: true },
);

export const PlatformSettings = model<IPlatformSettings>(
  "PlatformSettings",
  platformSettingsSchema,
);
