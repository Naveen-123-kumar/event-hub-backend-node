import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NextFunction, Request, Response } from "express";
import { authorize } from "../../middleware/authorization.middleware";
import { Permission, UserRole } from "../../modules/auth/auth.types";

function mockResponse() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
  return res;
}

describe("authorize", () => {
  it("lets a customer create a booking", () => {
    let called = false;
    const req = {
      user: { id: "u1", email: "a@b.co", role: UserRole.CUSTOMER },
    } as Request;
    const res = mockResponse();
    const next: NextFunction = () => {
      called = true;
    };
    authorize(Permission.BOOKING_CREATE)(req, res as unknown as Response, next);
    assert.equal(called, true);
    assert.equal(res.statusCode, 200);
  });

  it("blocks a customer from publishing events", () => {
    let called = false;
    const req = {
      user: { id: "u1", email: "a@b.co", role: UserRole.CUSTOMER },
    } as Request;
    const res = mockResponse();
    authorize(Permission.EVENT_PUBLISH)(req, res as unknown as Response, () => {
      called = true;
    });
    assert.equal(called, false);
    assert.equal(res.statusCode, 403);
  });

  it("lets a support agent read bookings they do not own", () => {
    let called = false;
    const req = {
      user: { id: "u1", email: "a@b.co", role: UserRole.SUPPORT_AGENT },
    } as Request;
    const res = mockResponse();
    authorize(Permission.BOOKING_VIEW)(req, res as unknown as Response, () => {
      called = true;
    });
    assert.equal(called, true);
  });

  it("blocks a customer from listing every booking", () => {
    const req = {
      user: { id: "u1", email: "a@b.co", role: UserRole.CUSTOMER },
    } as Request;
    const res = mockResponse();
    authorize(Permission.BOOKING_VIEW)(req, res as unknown as Response, () => undefined);
    assert.equal(res.statusCode, 403);
  });

  it("requires a signed-in user", () => {
    const res = mockResponse();
    authorize(Permission.BOOKING_CREATE)({} as Request, res as unknown as Response, () => undefined);
    assert.equal(res.statusCode, 401);
  });
});
