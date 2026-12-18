import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { Booking } from "../../bookings/booking.model";
import { BookingStatus } from "../../bookings/booking.types";
import {
  createBooking,
  cancelBooking,
  expireStaleBookings,
  confirmBookingPayment,
} from "../../bookings/booking.service";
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

  it("does not oversell 100 tickets across 500 concurrent holds", async () => {
    const seeded = await seedSellableTicket(`burst-${Date.now()}`);
    await Ticket.updateOne(
      { _id: seeded.ticketId },
      { quantity: 100, availableQuantity: 100, heldQuantity: 0, soldQuantity: 0 },
    );

    const requests = Array.from({ length: 500 }, (_, index) =>
      createBooking(seeded.userId, {
        eventId: seeded.eventId,
        items: [{ ticketId: seeded.ticketId, quantity: 1 }],
      }, {
        idempotencyKey: `burst-${index}-${Date.now()}`,
      }).then(() => true).catch(() => false),
    );
    const results = await Promise.all(requests);
    const successful = results.filter(Boolean).length;

    const ticket = await Ticket.findById(seeded.ticketId);
    const event = await Event.findById(seeded.eventId);
    assert.ok(successful <= 100);
    assert.equal(ticket?.heldQuantity, successful);
    assert.equal(ticket?.availableQuantity + (ticket?.heldQuantity ?? 0), 100);
    assert.equal(event?.reservedQuantity, successful);
  });

  it("returns one booking for duplicate concurrent idempotency requests", async () => {
    const seeded = await seedSellableTicket(`idem-${Date.now()}`);
    const key = `booking-${Date.now()}`;
    const input = {
      eventId: seeded.eventId,
      items: [{ ticketId: seeded.ticketId, quantity: 2 }],
    };

    const requests = await Promise.all(
      Array.from({ length: 20 }, () =>
        createBooking(seeded.userId, input, { idempotencyKey: key }).catch(() => null),
      ),
    );
    const bookings = requests.filter((booking): booking is NonNullable<typeof booking> => Boolean(booking));
    assert.equal(new Set(bookings.map((booking) => booking._id.toString())).size, 1);
    assert.equal(await Booking.countDocuments({ idempotencyKey: key }), 1);
  });

  it("prevents payment confirmation after a hold expires", async () => {
    const seeded = await seedSellableTicket(`expired-payment-${Date.now()}`);
    const booking = await createBooking(seeded.userId, {
      eventId: seeded.eventId,
      items: [{ ticketId: seeded.ticketId, quantity: 2 }],
    });
    await Booking.updateOne(
      { _id: booking._id },
      { expiresAt: new Date(Date.now() - 1000) },
    );
    await expireStaleBookings();

    await assert.rejects(
      () => confirmBookingPayment(booking._id.toString(), "payment-test"),
      /expired, cancelled, or already confirmed/,
    );
  });

  it("confirms a live hold and moves inventory from held to sold", async () => {
    const seeded = await seedSellableTicket(`confirm-${Date.now()}`);
    const booking = await createBooking(seeded.userId, {
      eventId: seeded.eventId,
      items: [{ ticketId: seeded.ticketId, quantity: 2 }],
    });

    const confirmed = await confirmBookingPayment(booking._id.toString(), "payment-confirm-test");
    const ticket = await Ticket.findById(seeded.ticketId);
    const event = await Event.findById(seeded.eventId);

    assert.equal(confirmed?.status, BookingStatus.CONFIRMED);
    assert.equal(ticket?.heldQuantity, 0);
    assert.equal(ticket?.soldQuantity, 2);
    assert.equal(ticket?.availableQuantity, 3);
    assert.equal(event?.reservedQuantity, 0);
    assert.equal(event?.confirmedQuantity, 2);
  });
});
