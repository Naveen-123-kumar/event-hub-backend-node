import { Types } from "mongoose";
import { UserRole } from "../auth/auth.types";
import { User } from "../auth/auth.model";
import { Event } from "./event.model";
import { Ticket } from "../../tickets/ticket.model";

type Actor = {
  id: string;
  role: UserRole | string;
  organizationId?: string;
};

function accessError(message: string, statusCode: number) {
  return Object.assign(new Error(message), { statusCode });
}

export async function assertEventAccess(user: Actor, eventId: string) {
  if (!Types.ObjectId.isValid(eventId)) {
    throw new Error("Invalid event ID");
  }
  const event = await Event.findById(eventId).select("organizationId");
  if (!event) throw accessError("Event not found", 404);

  if (user.role === UserRole.SUPER_ADMIN) return event.organizationId.toString();
  if (!user.organizationId || !Types.ObjectId.isValid(user.organizationId)) {
    throw accessError("Organization access required", 403);
  }
  if (event.organizationId.toString() !== user.organizationId) {
    throw accessError("Access denied for this organization", 403);
  }

  if (user.role === UserRole.EVENT_MANAGER) {
    const manager = await User.findOne({
      _id: new Types.ObjectId(user.id),
      role: UserRole.EVENT_MANAGER,
      organizationId: new Types.ObjectId(user.organizationId),
    }).select("assignedEventIds");
    const assigned = manager?.assignedEventIds?.some(
      (assignedId) => assignedId.toString() === eventId,
    );
    if (!assigned) throw accessError("Event is not assigned to this Event Manager", 403);
  }

  return user.organizationId;
}

async function assertTicketAccess(user: Actor, ticketId: string) {
  if (!Types.ObjectId.isValid(ticketId)) {
    throw new Error("Invalid ticket ID");
  }
  const ticket = await Ticket.findById(ticketId).select("eventId organizationId");
  if (!ticket) throw accessError("Ticket not found", 404);

  const eventOrganizationId = await assertEventAccess(user, ticket.eventId.toString());
  if (ticket.organizationId.toString() !== eventOrganizationId) {
    throw accessError("Ticket organization does not match its event", 403);
  }
  return eventOrganizationId;
}

export async function actorOrganizationId(
  user: Actor,
  hints: { organizationId?: string; eventId?: string; ticketId?: string } = {},
) {
  if (hints.eventId) {
    return assertEventAccess(user, hints.eventId);
  }

  if (hints.ticketId) {
    return assertTicketAccess(user, hints.ticketId);
  }

  if (user.role !== UserRole.SUPER_ADMIN) {
    if (!user.organizationId || !Types.ObjectId.isValid(user.organizationId)) {
      throw accessError("Organization access required", 403);
    }
    return user.organizationId;
  }

  if (hints.organizationId && Types.ObjectId.isValid(hints.organizationId)) {
    return hints.organizationId;
  }
  if (user.organizationId) return user.organizationId;

  throw accessError("organizationId is required for a platform admin", 403);
}

export function httpStatus(error: unknown, fallback = 400) {
  if (error && typeof error === "object" && "statusCode" in error) {
    const code = Number((error as { statusCode?: number }).statusCode);
    if (code >= 400 && code < 600) return code;
  }
  return fallback;
}
