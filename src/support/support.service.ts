import { Types } from "mongoose";
import { Booking } from "../bookings/booking.model";
import { User } from "../modules/auth/auth.model";
import { UserRole } from "../modules/auth/auth.types";
import { SupportTicket, SupportTicketStatus } from "./support.model";
import { searchRegex } from "../utils/search";

type Actor = { id: string; role: UserRole; organizationId?: string };

function actorTicketFilter(actor: Actor) {
  if (actor.role === UserRole.SUPER_ADMIN) return {};
  if (actor.role === UserRole.CUSTOMER) return { userId: new Types.ObjectId(actor.id) };
  if (!actor.organizationId) throw new Error("Organization access required");
  return { organizationId: new Types.ObjectId(actor.organizationId) };
}

export async function createSupportTicket(
  input: { subject: string; description: string; bookingId?: string },
  actor: Actor,
) {
  let organizationId: Types.ObjectId | undefined;
  if (input.bookingId) {
    if (!Types.ObjectId.isValid(input.bookingId)) throw new Error("Invalid booking ID");
    const filter: Record<string, unknown> = { _id: new Types.ObjectId(input.bookingId) };
    if (actor.role === UserRole.CUSTOMER) filter.userId = new Types.ObjectId(actor.id);
    else if (actor.role !== UserRole.SUPER_ADMIN) {
      if (!actor.organizationId) throw new Error("Organization access required");
      filter.organizationId = new Types.ObjectId(actor.organizationId);
    }
    const booking = await Booking.findOne(filter).select("organizationId");
    if (!booking) throw new Error("Booking not found");
    organizationId = booking.organizationId;
  } else if (actor.organizationId) {
    organizationId = new Types.ObjectId(actor.organizationId);
  }

  return SupportTicket.create({
    ...input,
    userId: new Types.ObjectId(actor.id),
    organizationId,
    status: SupportTicketStatus.OPEN,
  });
}

export async function listSupportTickets(
  actor: Actor,
  query: { page: number; limit: number; status?: SupportTicketStatus; q?: string },
) {
  const filter = actorTicketFilter(actor) as Record<string, unknown>;
  if (query.status) filter.status = query.status;
  if (query.q?.trim()) {
    const term = searchRegex(query.q);
    const users = await User.find({ $or: [{ email: term }, { name: term }] }).distinct("_id");
    const alternatives: Record<string, unknown>[] = [
      { subject: term },
      { description: term },
      { bookingId: term },
      { status: term },
      { priority: term },
    ];
    if (Types.ObjectId.isValid(query.q)) alternatives.push({ _id: new Types.ObjectId(query.q) });
    if (users.length) alternatives.push({ userId: { $in: users } });
    filter.$or = alternatives;
  }
  const [data, total] = await Promise.all([
    SupportTicket.find(filter)
      .populate("userId", "email")
      .populate("assignedTo", "email")
      .populate("organizationId", "name")
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    SupportTicket.countDocuments(filter),
  ]);
  return {
    data,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      pages: Math.ceil(total / query.limit),
    },
  };
}

export async function updateSupportTicket(
  ticketId: string,
  input: {
    status?: SupportTicketStatus;
    priority?: string;
    resolution?: string;
    assignedTo?: string | null;
  },
  actor: Actor,
) {
  if (!Types.ObjectId.isValid(ticketId)) throw new Error("Invalid ticket ID");
  const filter = { _id: new Types.ObjectId(ticketId), ...actorTicketFilter(actor) };
  const changes: Record<string, unknown> = {};
  if (input.status) changes.status = input.status;
  if (input.priority) changes.priority = input.priority;
  if (input.resolution !== undefined) changes.resolution = input.resolution;

  if (input.assignedTo !== undefined) {
    if (input.assignedTo === null) {
      changes.assignedTo = undefined;
    } else {
      if (!Types.ObjectId.isValid(input.assignedTo)) throw new Error("Invalid assignee ID");
      const assignee = await User.findOne({
        _id: new Types.ObjectId(input.assignedTo),
        role: UserRole.SUPPORT_AGENT,
        ...(actor.role === UserRole.SUPER_ADMIN || !actor.organizationId
          ? {}
          : { organizationId: new Types.ObjectId(actor.organizationId) }),
      }).select("_id");
      if (!assignee) throw new Error("Assignee must be a support agent in the same organization");
      changes.assignedTo = assignee._id;
    }
  }

  const ticket = await SupportTicket.findOneAndUpdate(
    filter,
    { $set: changes, ...(input.assignedTo === null ? { $unset: { assignedTo: 1 } } : {}) },
    { new: true, runValidators: true },
  );
  if (!ticket) throw new Error("Support ticket not found");
  return ticket;
}
