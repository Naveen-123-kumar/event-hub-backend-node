import { Schema, Types, model } from "mongoose";
import { UserRole } from "../modules/auth/auth.types";

export type ReportJobStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";

export interface IReportJob {
  requestedBy: Types.ObjectId;
  requesterRole: UserRole;
  organizationId?: Types.ObjectId;
  eventId?: Types.ObjectId;
  kind: "bookings" | "tickets" | "csv-validation";
  format: "csv" | "pdf";
  startDate?: Date;
  endDate?: Date;
  idempotencyKey?: string;
  requestHash?: string;
  status: ReportJobStatus;
  total: number;
  processed: number;
  successful: number;
  failed: number;
  attempts: number;
  leaseToken?: string;
  leaseUntil?: Date;
  inputKey?: string;
  outputKey?: string;
  error?: string;
  startedAt?: Date;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<IReportJob>({
  requestedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  requesterRole: { type: String, enum: Object.values(UserRole), required: true },
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization" },
  eventId: { type: Schema.Types.ObjectId, ref: "Event" },
  kind: { type: String, enum: ["bookings", "tickets", "csv-validation"], required: true },
  format: { type: String, enum: ["csv", "pdf"], required: true },
  startDate: Date,
  endDate: Date,
  idempotencyKey: { type: String, maxlength: 120 },
  requestHash: String,
  status: { type: String, enum: ["PENDING", "PROCESSING", "COMPLETED", "FAILED"], default: "PENDING", required: true },
  total: { type: Number, default: 0 },
  processed: { type: Number, default: 0 },
  successful: { type: Number, default: 0 },
  failed: { type: Number, default: 0 },
  attempts: { type: Number, default: 0 },
  leaseToken: String,
  leaseUntil: Date,
  inputKey: String,
  outputKey: String,
  error: String,
  startedAt: Date,
  completedAt: Date,
}, { timestamps: true });

schema.index({ status: 1, leaseUntil: 1, createdAt: 1 });
schema.index({ requestedBy: 1, createdAt: -1 });
schema.index(
  { requestedBy: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } },
);

export const ReportJob = model<IReportJob>("ReportJob", schema);
