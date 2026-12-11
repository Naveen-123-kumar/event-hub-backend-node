import { Document, model, Schema, Types } from "mongoose";

export enum EventReportStatus {
  OPEN = "open",
  UNDER_REVIEW = "under_review",
  DISMISSED = "dismissed",
  ACTIONED = "actioned",
}

export interface IEventReport extends Document {
  eventId: Types.ObjectId;
  reporterId: Types.ObjectId;
  reason: string;
  status: EventReportStatus;
  reviewedBy?: Types.ObjectId;
  reviewNote?: string;
  createdAt: Date;
  updatedAt: Date;
}

const eventReportSchema = new Schema<IEventReport>(
  {
    eventId: { type: Schema.Types.ObjectId, ref: "Event", required: true, index: true },
    reporterId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    reason: { type: String, required: true, trim: true, minlength: 10, maxlength: 2000 },
    status: {
      type: String,
      enum: Object.values(EventReportStatus),
      default: EventReportStatus.OPEN,
      index: true,
    },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reviewNote: { type: String, trim: true, maxlength: 2000 },
  },
  { timestamps: true },
);

eventReportSchema.index(
  { reporterId: 1, eventId: 1 },
  { unique: true, partialFilterExpression: { status: EventReportStatus.OPEN } },
);
eventReportSchema.index({ status: 1, createdAt: -1 });
export const EventReport = model<IEventReport>("EventReport", eventReportSchema);
