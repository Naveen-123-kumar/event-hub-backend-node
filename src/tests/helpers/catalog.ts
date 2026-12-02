import bcrypt from "bcrypt";
import { Types } from "mongoose";
import { User } from "../../modules/auth/auth.model";
import { UserRole } from "../../modules/auth/auth.types";
import { Event } from "../../modules/events/event.model";
import { EventStatus } from "../../modules/events/event.types";
import { Organization } from "../../modules/organizations/organization.model";
import { OrganizationStatus } from "../../modules/organizations/organization.types";
import { Ticket } from "../../tickets/ticket.model";
import { TicketStatus } from "../../tickets/ticket.types";

export async function seedSellableTicket(label: string) {
  const password = "HoldCheck123";
  const user = await User.create({
    email: `${label}@example.com`,
    password: await bcrypt.hash(password, 4),
    isEmailVerified: true,
    authProvider: "local",
    role: UserRole.CUSTOMER,
  });

  const organization = await Organization.create({
    name: `Org ${label}`,
    slug: `org-${label}`,
    status: OrganizationStatus.ACTIVE,
    createdBy: user._id,
  });

  const saleStart = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const saleEnd = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const startDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
  const endDate = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);

  const event = await Event.create({
    title: `Show ${label}`,
    organizationId: organization._id,
    createdBy: user._id,
    venue: "Test Hall",
    city: "Hyderabad",
    startDate,
    endDate,
    capacity: 100,
    registeredCount: 0,
    status: EventStatus.PUBLISHED,
  });

  const ticket = await Ticket.create({
    eventId: event._id,
    organizationId: organization._id,
    name: "GA",
    price: 500,
    quantity: 5,
    availableQuantity: 5,
    saleStartDate: saleStart,
    saleEndDate: saleEnd,
    status: TicketStatus.ACTIVE,
  });

  return {
    password,
    userId: user._id.toString(),
    email: user.email,
    eventId: event._id.toString(),
    ticketId: (ticket._id as Types.ObjectId).toString(),
  };
}
