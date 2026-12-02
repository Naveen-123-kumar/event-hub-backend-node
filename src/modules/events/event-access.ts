import { Types } from "mongoose";
import { UserRole } from "../auth/auth.types";
import { Event } from "./event.model";
import { Ticket } from "../../tickets/ticket.model";

type Actor = {
  role: UserRole | string;
  organizationId?: string;
};

export async function actorOrganizationId(
  user: Actor,
  hints: { organizationId?: string; eventId?: string; ticketId?: string } = {},
) {
  if (user.role !== UserRole.SUPER_ADMIN) {
    if (!user.organizationId) {
      const error = new Error("Organization access required");
      (error as Error & { statusCode?: number }).statusCode = 403;
      throw error;
    }
    return user.organizationId;
  }

  if (hints.eventId) {
    if (!Types.ObjectId.isValid(hints.eventId)) {
      throw new Error("Invalid event ID");
    }
    const event = await Event.findById(hints.eventId).select("organizationId");
    if (!event) throw new Error("Event not found");
    return event.organizationId.toString();
  }

  if (hints.ticketId && Types.ObjectId.isValid(hints.ticketId)) {
    const ticket = await Ticket.findById(hints.ticketId).select("organizationId");
    if (!ticket) throw new Error("Ticket not found");
    return ticket.organizationId.toString();
  }

  if (hints.organizationId && Types.ObjectId.isValid(hints.organizationId)) {
    return hints.organizationId;
  }
  if (user.organizationId) return user.organizationId;

  const error = new Error("organizationId is required for a platform admin");
  (error as Error & { statusCode?: number }).statusCode = 403;
  throw error;
}

export function httpStatus(error: unknown, fallback = 400) {
  if (error && typeof error === "object" && "statusCode" in error) {
    const code = Number((error as { statusCode?: number }).statusCode);
    if (code >= 400 && code < 600) return code;
  }
  return fallback;
}
