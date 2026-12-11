import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ticketSaleDateError } from "../../tickets/ticket-date-validation";

const now = new Date("2026-12-20T00:00:00.000Z");
const eventStart = new Date("2027-01-01T04:30:00.000Z");

describe("ticket sale date validation", () => {
  it("accepts a sale window spanning dates, months, and years", () => {
    assert.equal(
      ticketSaleDateError(
        new Date("2026-12-25T03:30:00.000Z"),
        new Date("2026-12-31T17:30:00.000Z"),
        eventStart,
        now,
      ),
      null,
    );
  });

  it("requires sale end to be strictly before event start", () => {
    assert.equal(
      ticketSaleDateError(
        new Date("2026-12-25T03:30:00.000Z"),
        eventStart,
        eventStart,
        now,
      ),
      "Ticket sale must end before the event starts.",
    );
    assert.equal(
      ticketSaleDateError(
        new Date("2026-12-25T03:30:00.000Z"),
        new Date(eventStart.getTime() + 1),
        eventStart,
        now,
      ),
      "Ticket sale must end before the event starts.",
    );
  });

  it("requires sale end to be after sale start", () => {
    const saleStart = new Date("2026-12-25T03:30:00.000Z");
    assert.equal(
      ticketSaleDateError(saleStart, saleStart, eventStart, now),
      "Sale end must be after sale start.",
    );
    assert.equal(
      ticketSaleDateError(
        new Date("2026-12-26T03:30:00.000Z"),
        new Date("2026-12-25T17:30:00.000Z"),
        eventStart,
        now,
      ),
      "Sale end must be after sale start.",
    );
  });

  it("rejects sale starts in the past when the start date is being set", () => {
    assert.equal(
      ticketSaleDateError(
        new Date("2026-12-19T23:00:00.000Z"),
        new Date("2026-12-31T17:30:00.000Z"),
        eventStart,
        now,
      ),
      "Ticket sales cannot start in the past.",
    );
    assert.equal(
      ticketSaleDateError(
        new Date("2026-12-19T23:00:00.000Z"),
        new Date("2026-12-31T17:30:00.000Z"),
        eventStart,
        now,
        false,
      ),
      null,
    );
  });
});
