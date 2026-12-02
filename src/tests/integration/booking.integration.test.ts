import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { Booking } from "../../bookings/booking.model";
import { BookingStatus } from "../../bookings/booking.types";
import { createBooking, cancelBooking, expireStaleBookings } from "../../bookings/booking.service";
import { Event } from "../../modules/events/event.model";
import { Ticket } from "../../tickets/ticket.model";
import { seedSellableTicket } from "../helpers/catalog";
import { clearTestMongo, connectTestMongo, disconnectTestMongo } from "../helpers/mongo";

describe("booking inventory integration", () => {
  before(async () => {
    await connectTestMongo();
  });

  beforeEach(async () => {
    await clearTestMongo();
  });

  after(async () => {
    await disconnectTestMongo();
  });

  it("holds seats and restores them on cancel", async () => {
    const seeded = await seedSellableTicket(`hold-${Date.now()}`);

    const booking = await createBooking(seeded.userId, {
      eventId: seeded.eventId,
      items: [{ ticketId: seeded.ticketId, quantity: 2 }],
    });

    const held = await Ticket.findById(seeded.ticketId);
    assert.equal(held?.availableQuantity, 3);
    assert.equal(booking.totalAmount, 1000);

    await cancelBooking(booking._id.toString(), seeded.userId);

    const restored = await Ticket.findById(seeded.ticketId);
    assert.equal(restored?.availableQuantity, 5);
  });

  it("refuses a hold larger than remaining stock", async () => {
    const seeded = await seedSellableTicket(`oversell-${Date.now()}`);

    await assert.rejects(
      () =>
        createBooking(seeded.userId, {
          eventId: seeded.eventId,
          items: [{ ticketId: seeded.ticketId, quantity: 6 }],
        }),
      /unavailable or insufficient quantity/,
    );

    const ticket = await Ticket.findById(seeded.ticketId);
    assert.equal(ticket?.availableQuantity, 5);
  });

  it("adds duplicate lines before checking inventory", async () => {
    const seeded = await seedSellableTicket(`dup-${Date.now()}`);

    await assert.rejects(
      () =>
        createBooking(seeded.userId, {
          eventId: seeded.eventId,
          items: [
            { ticketId: seeded.ticketId, quantity: 3 },
            { ticketId: seeded.ticketId, quantity: 3 },
          ],
        }),
      /unavailable or insufficient quantity/,
    );

    const ticket = await Ticket.findById(seeded.ticketId);
    assert.equal(ticket?.availableQuantity, 5);
  });

  it("refuses a hold that would pass the event capacity", async () => {
    const seeded = await seedSellableTicket(`cap-${Date.now()}`);
    await Event.updateOne({ _id: seeded.eventId }, { capacity: 4 });

    await assert.rejects(
      () =>
        createBooking(seeded.userId, {
          eventId: seeded.eventId,
          items: [{ ticketId: seeded.ticketId, quantity: 5 }],
        }),
      /Event capacity exceeded/,
    );

    const ticket = await Ticket.findById(seeded.ticketId);
    assert.equal(ticket?.availableQuantity, 5);
  });

  it("returns seats when a hold expires", async () => {
    const seeded = await seedSellableTicket(`exp-${Date.now()}`);
    const booking = await createBooking(seeded.userId, {
      eventId: seeded.eventId,
      items: [{ ticketId: seeded.ticketId, quantity: 2 }],
    });
    await Booking.updateOne({ _id: booking._id }, { expiresAt: new Date(Date.now() - 1000) });

    const expired = await expireStaleBookings();
    assert.equal(expired, 1);

    const stored = await Booking.findById(booking._id);
    const ticket = await Ticket.findById(seeded.ticketId);
    assert.equal(stored?.status, BookingStatus.EXPIRED);
    assert.equal(ticket?.availableQuantity, 5);
  });
});
