import { Document, model, Schema, Types } from "mongoose";

export enum SupportTicketStatus {
  OPEN = "open",
  IN_PROGRESS = "in_progress",
  WAITING = "waiting",
  RESOLVED = "resolved",
  CLOSED = "closed",
}

export enum SupportTicketPriority {
  LOW = "low",
  NORMAL = "normal",
  HIGH = "high",
  URGENT = "urgent",
}

export enum SupportTicketCategory {
  GENERAL = "general",
  BOOKING = "booking",
  PAYMENT = "payment",
  REFUND = "refund",
  EVENT = "event",
  ACCOUNT = "account",
  TECHNICAL = "technical",
}

export interface ISupportTicket extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  bookingId?: string;
  subject: string;
  description: string;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  assignedTo?: Types.ObjectId;
  resolution?: string;
  category: SupportTicketCategory;
  escalatedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const supportTicketSchema = new Schema<ISupportTicket>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", index: true },
    bookingId: { type: String, trim: true, maxlength: 120 },
    subject: { type: String, required: true, trim: true, minlength: 3, maxlength: 200 },
    description: { type: String, required: true, trim: true, minlength: 10, maxlength: 5000 },
    status: {
      type: String,
      enum: Object.values(SupportTicketStatus),
      default: SupportTicketStatus.OPEN,
      index: true,
    },
    priority: {
      type: String,
      enum: Object.values(SupportTicketPriority),
      default: SupportTicketPriority.NORMAL,
      index: true,
    },
    assignedTo: { type: Schema.Types.ObjectId, ref: "User" },
    resolution: { type: String, trim: true, maxlength: 3000 },
    category: {
      type: String,
      enum: Object.values(SupportTicketCategory),
      default: SupportTicketCategory.GENERAL,
      index: true,
    },
    escalatedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

supportTicketSchema.index({ status: 1, priority: -1, createdAt: -1 });
supportTicketSchema.index({ organizationId: 1, createdAt: -1 });
supportTicketSchema.index({ userId: 1, createdAt: -1 });
export const SupportTicket = model<ISupportTicket>("SupportTicket", supportTicketSchema);
