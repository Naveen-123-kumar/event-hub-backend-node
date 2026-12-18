import { Document, model, Schema, Types } from "mongoose";

export interface ISupportMessage extends Document {
  ticketId: Types.ObjectId;
  senderId: Types.ObjectId;
  senderRole: string;
  visibility: "customer" | "internal";
  message: string;
  createdAt: Date;
  updatedAt: Date;
}

const supportMessageSchema = new Schema<ISupportMessage>(
  {
    ticketId: { type: Schema.Types.ObjectId, ref: "SupportTicket", required: true, index: true },
    senderId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    senderRole: { type: String, required: true, trim: true },
    visibility: {
      type: String,
      enum: ["customer", "internal"],
      default: "customer",
      required: true,
      index: true,
    },
    message: { type: String, required: true, trim: true, minlength: 1, maxlength: 5000 },
  },
  { timestamps: true },
);

supportMessageSchema.index({ ticketId: 1, createdAt: 1 });
export const SupportMessage = model<ISupportMessage>("SupportMessage", supportMessageSchema);
