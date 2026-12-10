import { Document, model, Schema, Types } from "mongoose";
import { UserRole } from "../modules/auth/auth.types";

export interface IAuditLog extends Document {
  actorId: Types.ObjectId;
  actorEmail: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId?: string;
  organizationId?: Types.ObjectId;
  reason?: string;
  metadata?: Record<string, unknown>;
  requestId?: string;
  ipAddress?: string;
  createdAt: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    actorId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    actorEmail: { type: String, required: true, lowercase: true, trim: true },
    actorRole: { type: String, enum: Object.values(UserRole), required: true },
    action: { type: String, required: true, trim: true, maxlength: 120, index: true },
    targetType: { type: String, required: true, trim: true, maxlength: 80, index: true },
    targetId: { type: String, trim: true, maxlength: 120 },
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", index: true },
    reason: { type: String, trim: true, maxlength: 1000 },
    metadata: { type: Schema.Types.Mixed },
    requestId: { type: String, trim: true, maxlength: 120 },
    ipAddress: { type: String, trim: true, maxlength: 80 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

auditLogSchema.index({ createdAt: -1 });
export const AuditLog = model<IAuditLog>("AuditLog", auditLogSchema);