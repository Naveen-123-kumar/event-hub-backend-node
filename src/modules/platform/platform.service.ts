import { PlatformSettings } from "./platform.model";

const DEFAULTS = {
  key: "platform" as const,
  bookingHoldMinutes: 15,
  commissionRateBps: 0,
  notificationsEnabled: true,
};

export async function getPlatformSettings() {
  return PlatformSettings.findOneAndUpdate(
    { key: "platform" },
    { $setOnInsert: DEFAULTS },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
}

export async function updatePlatformSettings(
  changes: {
    bookingHoldMinutes?: number;
    commissionRateBps?: number;
    notificationsEnabled?: boolean;
    supportEmail?: string | null;
  },
  actorId: string,
) {
  const set: Record<string, unknown> = { updatedBy: actorId };
  for (const [key, value] of Object.entries(changes)) {
    if (value !== undefined) set[key] = value;
  }
  return PlatformSettings.findOneAndUpdate(
    { key: "platform" },
    { $set: set, $setOnInsert: DEFAULTS },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  ).lean();
}
