import { Types } from "mongoose";
import { Booking } from "../bookings/booking.model";
import { User } from "../modules/auth/auth.model";
import { UserRole } from "../modules/auth/auth.types";
import { SupportTicket, SupportTicketCategory, SupportTicketStatus } from "./support.model";
import { searchRegex } from "../utils/search";
import { notifyUser } from "../notifications/notification.service";
import { SupportMessage } from "./support-message.model";
import { SupportHistory } from "./support-history.model";

type Actor = { id: string; role: UserRole; organizationId?: string };

function actorTicketFilter(actor: Actor) {
  if (actor.role === UserRole.SUPER_ADMIN) return {};
  if (actor.role === UserRole.CUSTOMER) return { userId: new Types.ObjectId(actor.id) };
  if (!actor.organizationId) throw new Error("Organization access required");
  return { organizationId: new Types.ObjectId(actor.organizationId) };
}

export async function createSupportTicket(
  input: { subject: string; description: string; bookingId?: string; category?: SupportTicketCategory },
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

  const ticket = await SupportTicket.create({
    ...input,
    userId: new Types.ObjectId(actor.id),
    organizationId,
    status: SupportTicketStatus.OPEN,
  });
  await SupportHistory.create({
    ticketId: ticket._id,
    actorId: new Types.ObjectId(actor.id),
    actorRole: actor.role,
    action: "ticket.created",
    details: { category: ticket.category, priority: ticket.priority },
  });
  if (organizationId) {
    const agents = await User.find()
      .where("organizationId")
      .equals(organizationId)
      .where("role")
      .equals(UserRole.SUPPORT_AGENT)
      .where("accountStatus")
      .equals("active")
      .select("_id");
    await Promise.all(agents.map((agent) => notifyUser(String(agent.get("_id")), {
      title: "New support ticket",
      body: `${ticket.subject} needs review.`,
      type: "system",
    })));
  }
  return ticket;
}

export async function listSupportTickets(
  actor: Actor,
  query: {
    page: number;
    limit: number;
    status?: SupportTicketStatus;
    priority?: string;
    queue?: "all" | "mine" | "unassigned";
    q?: string;
  },
) {
  const filter = actorTicketFilter(actor) as Record<string, unknown>;
  if (query.status) filter.status = query.status;
  if (query.priority) filter.priority = query.priority;
  if (query.queue === "mine" && actor.role !== UserRole.SUPER_ADMIN) {
    filter.assignedTo = new Types.ObjectId(actor.id);
  }
  if (query.queue === "mine" && actor.role === UserRole.SUPER_ADMIN) {
    filter.assignedTo = new Types.ObjectId(actor.id);
  }
  if (query.queue === "unassigned") filter.assignedTo = { $exists: false };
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
    category?: SupportTicketCategory;
    escalate?: boolean;
  },
  actor: Actor,
) {
  if (!Types.ObjectId.isValid(ticketId)) throw new Error("Invalid ticket ID");
  const filter = { _id: new Types.ObjectId(ticketId), ...actorTicketFilter(actor) };
  const existingTicket = await SupportTicket.findOne(filter).select("organizationId");
  if (!existingTicket) throw new Error("Support ticket not found");
  const changes: Record<string, unknown> = {};
  if (input.status) changes.status = input.status;
  if (input.priority) changes.priority = input.priority;
  if (input.resolution !== undefined) changes.resolution = input.resolution;
  if (input.category) changes.category = input.category;
  if (input.escalate) changes.escalatedAt = new Date();

  if (input.assignedTo !== undefined) {
    if (input.assignedTo === null) {
      changes.assignedTo = undefined;
    } else {
      if (!Types.ObjectId.isValid(input.assignedTo)) throw new Error("Invalid assignee ID");
      if (!existingTicket.organizationId) throw new Error("Ticket must belong to an organization before assignment");
      const assignee = await User.findOne({
        _id: new Types.ObjectId(input.assignedTo),
        role: UserRole.SUPPORT_AGENT,
        organizationId: existingTicket.organizationId,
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

  await SupportHistory.create({
    ticketId: ticket._id,
    actorId: new Types.ObjectId(actor.id),
    actorRole: actor.role,
    action: "ticket.updated",
    details: changes,
  });

  if (input.assignedTo && ticket.assignedTo) {
    void notifyUser(String(ticket.assignedTo), {
      title: "Support ticket assigned",
      body: `${ticket.subject} was assigned to you.`,
      type: "system",
    });
  }
  return ticket;
}

export async function getSupportTicket(ticketId: string, actor: Actor) {
  if (!Types.ObjectId.isValid(ticketId)) throw new Error("Invalid ticket ID");
  const filter = { _id: new Types.ObjectId(ticketId), ...actorTicketFilter(actor) };
  const ticket = await SupportTicket.findOne(filter)
    .populate("userId", "name email phone")
    .populate("assignedTo", "name email")
    .populate("organizationId", "name")
    .lean();
  if (!ticket) throw new Error("Support ticket not found");

  const messageFilter: Record<string, unknown> = { ticketId: ticket._id };
  if (actor.role === UserRole.CUSTOMER) {
    messageFilter.visibility = "customer";
  }
  const [messages, history, booking] = await Promise.all([
    SupportMessage.find(messageFilter).populate("senderId", "name email role").sort({ createdAt: 1 }).lean(),
    SupportHistory.find({ ticketId: ticket._id }).populate("actorId", "name email role").sort({ createdAt: -1 }).lean(),
    ticket.bookingId ? Booking.findById(ticket.bookingId).lean() : Promise.resolve(null),
  ]);

  return { ticket, messages, history, booking };
}

export async function addSupportMessage(
  ticketId: string,
  actor: Actor,
  input: { message: string; visibility: "customer" | "internal" },
) {
  if (!Types.ObjectId.isValid(ticketId)) throw new Error("Invalid ticket ID");
  if (input.visibility === "internal" && actor.role === UserRole.CUSTOMER) {
    throw new Error("Customers cannot add internal messages");
  }
  const filter = { _id: new Types.ObjectId(ticketId), ...actorTicketFilter(actor) };
  const ticket = await SupportTicket.findOne(filter).select("subject userId assignedTo");
  if (!ticket) throw new Error("Support ticket not found");

  const message = await SupportMessage.create({
    ticketId: ticket._id,
    senderId: new Types.ObjectId(actor.id),
    senderRole: actor.role,
    visibility: input.visibility,
    message: input.message,
  });
  await SupportHistory.create({
    ticketId: ticket._id,
    actorId: new Types.ObjectId(actor.id),
    actorRole: actor.role,
    action: "message.added",
    details: { visibility: input.visibility },
  });

  if (actor.role !== UserRole.CUSTOMER && input.visibility === "customer") {
    void notifyUser(ticket.userId.toString(), {
      title: "Support replied",
      body: `A new response was added to ${ticket.subject}.`,
      type: "system",
    });
  }
  return message;
}

export async function getSupportDashboard(actor: Actor) {
  const filter = actorTicketFilter(actor) as Record<string, unknown>;
  const [counts, assigned, unassigned, recent] = await Promise.all([
    SupportTicket.aggregate([
      { $match: filter },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    actor.role === UserRole.SUPER_ADMIN
      ? SupportTicket.countDocuments({ ...filter, assignedTo: new Types.ObjectId(actor.id) })
      : SupportTicket.countDocuments({ ...filter, assignedTo: new Types.ObjectId(actor.id) }),
    SupportTicket.countDocuments({ ...filter, assignedTo: { $exists: false } }),
    SupportTicket.find(filter)
      .populate("userId", "name email")
      .populate("assignedTo", "name email")
      .sort({ updatedAt: -1 })
      .limit(10)
      .lean(),
  ]);
  const statusCounts: Record<string, number> = {};
  for (const row of counts) statusCounts[String(row._id)] = row.count;
  return {
    total: Object.values(statusCounts).reduce((sum, count) => sum + count, 0),
    open: statusCounts.open ?? 0,
    inProgress: statusCounts.in_progress ?? 0,
    waiting: statusCounts.waiting ?? 0,
    resolved: statusCounts.resolved ?? 0,
    closed: statusCounts.closed ?? 0,
    assigned,
    unassigned,
    recent,
  };
}
