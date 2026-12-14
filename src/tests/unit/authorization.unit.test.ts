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

  it("lets a customer create and view support tickets", () => {
    for (const permission of [Permission.SUPPORT_CREATE, Permission.SUPPORT_VIEW]) {
      const res = mockResponse();
      let called = false;
      authorize(permission)(
        { user: { id: "u1", email: "a@b.co", role: UserRole.CUSTOMER } } as Request,
        res as unknown as Response,
        () => {
          called = true;
        },
      );
      assert.equal(called, true, `Customer should have ${permission}`);
      assert.equal(res.statusCode, 200);
    }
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

  it("reserves platform-wide administration permissions for Super Admin", () => {
    const permissions = [
      Permission.ORGANIZATION_LIFECYCLE_MANAGE,
      Permission.USER_MANAGE_STATUS,
      Permission.PAYMENT_MANAGE,
      Permission.AUDIT_VIEW,
      Permission.SETTINGS_MANAGE,
      Permission.NOTIFICATION_MANAGE,
      Permission.ROLE_VIEW,
    ];

    for (const permission of permissions) {
      const superAdminResponse = mockResponse();
      authorize(permission)(
        { user: { id: "admin", email: "admin@example.com", role: UserRole.SUPER_ADMIN } } as Request,
        superAdminResponse as unknown as Response,
        () => undefined,
      );
      assert.equal(superAdminResponse.statusCode, 200, `Super Admin should have ${permission}`);

      const organizationAdminResponse = mockResponse();
      authorize(permission)(
        { user: { id: "org-admin", email: "org@example.com", role: UserRole.ORGANIZATION_ADMIN } } as Request,
        organizationAdminResponse as unknown as Response,
        () => undefined,
      );
      assert.equal(organizationAdminResponse.statusCode, 403, `Organization Admin must not have ${permission}`);
    }
  });
});
