import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createBookingSchema } from "../../bookings/booking.schema";

const eventId = "64b7f3c2a1d4e5f678901234";
const ticketId = "64b7f3c2a1d4e5f678901235";

describe("createBookingSchema", () => {
  it("accepts an event and a positive quantity", () => {
    const parsed = createBookingSchema.parse({
      eventId,
      items: [{ ticketId, quantity: 2 }],
    });
    assert.equal(parsed.items[0]?.quantity, 2);
  });

  it("rejects an empty cart", () => {
    const result = createBookingSchema.safeParse({ eventId, items: [] });
    assert.equal(result.success, false);
  });

  it("rejects a quantity above the per-order cap", () => {
    const result = createBookingSchema.safeParse({
      eventId,
      items: [{ ticketId, quantity: 21 }],
    });
    assert.equal(result.success, false);
  });

  it("rejects a fractional quantity", () => {
    const result = createBookingSchema.safeParse({
      eventId,
      items: [{ ticketId, quantity: 1.5 }],
    });
    assert.equal(result.success, false);
  });
});
