import { Types } from "mongoose";
import { User } from "../modules/auth/auth.model";
import { AccountStatus } from "../modules/auth/auth.types";
import { Notification } from "./notification.model";
import { searchRegex } from "../utils/search";

export async function notifyUser(
  userId: string,
  input: {
    title: string;
    body: string;
    type?: "booking" | "payment" | "system" | "event";
  },
) {
  if (!Types.ObjectId.isValid(userId)) return null;
  return Notification.create({
    userId: new Types.ObjectId(userId),
    title: input.title,
    body: input.body,
    type: input.type ?? "system",
  });
}

export async function listNotifications(userId: string, page = 1, limit = 20, q?: string) {
  const filter = { userId: new Types.ObjectId(userId) };
  if (q?.trim()) {
    Object.assign(filter, {
      $or: [{ title: searchRegex(q) }, { body: searchRegex(q) }, { type: searchRegex(q) }],
    });
  }
  const [data, total] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Notification.countDocuments(filter),
  ]);
  return { data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

export async function markNotificationRead(notificationId: string, userId: string) {
  if (!Types.ObjectId.isValid(notificationId)) throw new Error("Invalid notification ID");
  const notification = await Notification.findOneAndUpdate(
    { _id: new Types.ObjectId(notificationId), userId: new Types.ObjectId(userId) },
    { $set: { readAt: new Date() } },
    { new: true },
  );
  if (!notification) throw new Error("Notification not found");
  return notification;
}

export async function countUnreadNotifications(userId: string) {
  return Notification.countDocuments({
    userId: new Types.ObjectId(userId),
    readAt: null,
  });
}

export async function markAllNotificationsRead(userId: string) {
  const result = await Notification.updateMany(
    { userId: new Types.ObjectId(userId), readAt: null },
    { $set: { readAt: new Date() } },
  );
  return result.modifiedCount;
}

export async function deleteNotification(notificationId: string, userId: string) {
  if (!Types.ObjectId.isValid(notificationId)) throw new Error("Invalid notification ID");
  const result = await Notification.deleteOne({
    _id: new Types.ObjectId(notificationId),
    userId: new Types.ObjectId(userId),
  });
  if (!result.deletedCount) throw new Error("Notification not found");
}

export async function broadcastNotification(input: {
  title: string;
  body: string;
  type: "booking" | "payment" | "system" | "event";
}) {
  const userIds = await User.find({ accountStatus: { $ne: AccountStatus.BLOCKED } }).distinct("_id");
  for (let offset = 0; offset < userIds.length; offset += 500) {
    const records = userIds.slice(offset, offset + 500).map((userId) => ({
      userId,
      ...input,
    }));
    await Notification.insertMany(records, { ordered: true });
  }
  return { recipients: userIds.length };
}