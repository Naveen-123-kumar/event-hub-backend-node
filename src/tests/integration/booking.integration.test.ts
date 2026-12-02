import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createBooking, cancelBooking } from "../../bookings/booking.service";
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
});
