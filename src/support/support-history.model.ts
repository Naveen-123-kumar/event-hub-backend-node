import { Document, model, Schema, Types } from "mongoose";

export interface ISupportHistory extends Document {
  ticketId: Types.ObjectId;
  actorId: Types.ObjectId;
  actorRole: string;
  action: string;
  details?: Record<string, unknown>;
  createdAt: Date;
}

const supportHistorySchema = new Schema<ISupportHistory>(
  {
    ticketId: { type: Schema.Types.ObjectId, ref: "SupportTicket", required: true, index: true },
    actorId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    actorRole: { type: String, required: true, trim: true },
    action: { type: String, required: true, trim: true, maxlength: 120 },
    details: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

supportHistorySchema.index({ ticketId: 1, createdAt: -1 });
export const SupportHistory = model<ISupportHistory>("SupportHistory", supportHistorySchema);
