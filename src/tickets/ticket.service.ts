import { Types } from "mongoose";

import { Event } from "../modules/events/event.model";
import { EventStatus } from "../modules/events/event.types";
import { Ticket } from "./ticket.model";
import { ticketSaleDateError } from "./ticket-date-validation";
import {
  CreateTicketInput,
  TicketStatus,
  UpdateTicketInput,
} from "./ticket.types";
import { searchRegex } from "../utils/search";

export const createTicket = async (
  eventId: string,
  organizationId: string,
  data: CreateTicketInput,
) => {
  if (!Types.ObjectId.isValid(eventId)) {
    throw new Error("Invalid event ID");
  }

  if (!Types.ObjectId.isValid(organizationId)) {
    throw new Error("Invalid organization ID");
  }

  const event = await Event.findOne({
    _id: eventId,
    organizationId,
  });

  if (!event) {
    throw new Error("Event not found");
  }

  if (event.status !== EventStatus.DRAFT) {
    throw new Error("Tickets can only be created for draft events");
  }

  const dateError = ticketSaleDateError(
    data.saleStartDate,
    data.saleEndDate,
    event.startDate,
  );
  if (dateError) {
    throw new Error(dateError);
  }

  const ticket = await Ticket.create({
    eventId,
    organizationId,
    name: data.name,
    description: data.description,
    price: data.price,
    quantity: data.quantity,
    availableQuantity: data.quantity,
    heldQuantity: 0,
    soldQuantity: 0,
    saleStartDate: data.saleStartDate,
    saleEndDate: data.saleEndDate,
    status: TicketStatus.ACTIVE,
  });

  return ticket;
};
export const getEventTickets = async (
  eventId: string,
  organizationId?: string,
  query: { q?: string; page?: number; limit?: number; sort?: string; order?: string } = {},
) => {
  if (!Types.ObjectId.isValid(eventId)) {
    throw new Error("Invalid event ID");
  }

  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(100, Math.max(1, query.limit ?? 50));
  const filter: Record<string, unknown> = {
    eventId,
  };

  if (organizationId) {
    filter.organizationId = organizationId;
  }
  if (query.q?.trim()) {
    filter.name = searchRegex(query.q);
  }

  const field = query.sort === "name" ? "name" : "price";
  const dir = query.order === "desc" || query.sort?.startsWith("-") ? -1 : 1;

  const [data, total] = await Promise.all([
    Ticket.find(filter)
      .sort({ [field]: dir })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Ticket.countDocuments(filter),
  ]);

  return {
    data,
    pagination: {
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit) || 1),
    },
  };
};
export const getTicketById = async (
  ticketId: string,
  organizationId?: string,
) => {
  if (!Types.ObjectId.isValid(ticketId)) {
    throw new Error("Invalid ticket ID");
  }

  const filter: Record<string, unknown> = {
    _id: ticketId,
  };

  if (organizationId) {
    filter.organizationId = organizationId;
  }

  const ticket = await Ticket.findOne(filter).lean();

  if (!ticket) {
    throw new Error("Ticket not found");
  }

  return ticket;
};
export const updateTicket = async (
  ticketId: string,
  organizationId: string,
  data: UpdateTicketInput,
) => {
  if (!Types.ObjectId.isValid(ticketId)) {
    throw new Error("Invalid ticket ID");
  }

  const ticket = await Ticket.findOne({
    _id: ticketId,
    organizationId,
  });

  if (!ticket) {
    throw new Error("Ticket not found");
  }

  const soldQuantity = ticket.soldQuantity ?? ticket.quantity - ticket.availableQuantity - (ticket.heldQuantity ?? 0);
  const heldQuantity = ticket.heldQuantity ?? 0;
  if (data.quantity !== undefined && data.quantity < soldQuantity) {
    throw new Error(
      `Quantity cannot be less than sold quantity (${soldQuantity})`,
    );
  }

  if (data.saleStartDate !== undefined || data.saleEndDate !== undefined) {
    const event = await Event.findOne({
      _id: ticket.eventId,
      organizationId,
    }).select("startDate");
    if (!event) {
      throw new Error("Event not found");
    }

    const dateError = ticketSaleDateError(
      data.saleStartDate ?? ticket.saleStartDate,
      data.saleEndDate ?? ticket.saleEndDate,
      event.startDate,
      new Date(),
      data.saleStartDate !== undefined,
    );
    if (dateError) {
      throw new Error(dateError);
    }
  }

  if (data.quantity !== undefined) {
    const newAvailableQuantity = data.quantity - heldQuantity - soldQuantity;

    ticket.quantity = data.quantity;
    ticket.availableQuantity = newAvailableQuantity;
  }

  if (data.name !== undefined) {
    ticket.name = data.name;
  }

  if (data.description !== undefined) {
    ticket.description = data.description;
  }

  if (data.price !== undefined) {
    ticket.price = data.price;
  }

  if (data.saleStartDate !== undefined) {
    ticket.saleStartDate = data.saleStartDate;
  }

  if (data.saleEndDate !== undefined) {
    ticket.saleEndDate = data.saleEndDate;
  }

  await ticket.save();

  return ticket;
};
export const deleteTicket = async (
  ticketId: string,
  organizationId: string,
) => {
  if (!Types.ObjectId.isValid(ticketId)) {
    throw new Error("Invalid ticket ID");
  }

  const ticket = await Ticket.findOne({
    _id: ticketId,
    organizationId,
  });

  if (!ticket) {
    throw new Error("Ticket not found");
  }

  const soldQuantity = ticket.soldQuantity ?? ticket.quantity - ticket.availableQuantity - (ticket.heldQuantity ?? 0);

  if (soldQuantity > 0) {
    throw new Error(
      "Ticket cannot be deleted because tickets have already been sold",
    );
  }

  await Ticket.deleteOne({
    _id: ticketId,
    organizationId,
  });

  return ticket;
};
