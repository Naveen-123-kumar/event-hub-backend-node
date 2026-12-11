import { Document, model, Schema, Types } from "mongoose";

import { OrganizationStatus } from "./organization.types";

export interface IOrganization extends Document {
  name: string;
  slug: string;
  description?: string;
  email?: string;
  phone?: string;
  logo?: string;

  status: OrganizationStatus;
  statusReason?: string;
  reviewedBy?: Types.ObjectId;
  reviewedAt?: Date;

  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;

  createdAt: Date;
  updatedAt: Date;
}

const organizationSchema = new Schema<IOrganization>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    description: {
      type: String,
      trim: true,
    },

    email: {
      type: String,
      lowercase: true,
      trim: true,
    },

    phone: {
      type: String,
      trim: true,
    },

    logo: {
      type: String,
      trim: true,
    },

    status: {
      type: String,
      enum: Object.values(OrganizationStatus),
      default: OrganizationStatus.ACTIVE,
      required: true,
    },
    statusReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    reviewedAt: {
      type: Date,
    },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  },
);

organizationSchema.index({
  name: "text",
  description: "text",
});
organizationSchema.index({ createdAt: -1 });

export const Organization = model<IOrganization>(
  "Organization",
  organizationSchema,
);
