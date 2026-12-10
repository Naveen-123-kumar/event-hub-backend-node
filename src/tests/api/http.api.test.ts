import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import request from "supertest";
import app from "../../app";
import { AuditLog } from "../../audit/audit.model";
import { Otp, RefreshToken, User } from "../../modules/auth/auth.model";
import { UserRole } from "../../modules/auth/auth.types";
import { Organization } from "../../modules/organizations/organization.model";
import { generateAccessToken } from "../../utils/jwt";
import { seedSellableTicket } from "../helpers/catalog";
import { clearTestMongo, connectTestMongo, disconnectTestMongo } from "../helpers/mongo";

describe("HTTP API", () => {
  before(async () => {
    await connectTestMongo();
  });

  beforeEach(async () => {
    await clearTestMongo();
  });

  after(async () => {
    await disconnectTestMongo();
  });

  it("reports health", async () => {
    const response = await request(app).get("/api/health");
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
  });

  it("rejects a booking with no session", async () => {
    const response = await request(app).post("/api/bookings").send({
      eventId: "64b7f3c2a1d4e5f678901234",
      items: [{ ticketId: "64b7f3c2a1d4e5f678901235", quantity: 1 }],
    });
    assert.equal(response.status, 401);
  });

  it("rejects registration that fails the schema", async () => {
    const response = await request(app).post("/api/auth/register").send({
      email: "not-an-email",
      password: "short",
    });
    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
  });

  it("writes audit logs with the ID of a populated organization during user updates", async () => {
    const actor = await User.create({
      email: "audit-admin@example.com",
      password: "hashed-password",
      isEmailVerified: true,
      role: UserRole.SUPER_ADMIN,
    });
    const sessionId = "audit-admin-session";
    await RefreshToken.create({
      userId: actor._id,
      token: "audit-admin-refresh-token",
      familyId: "audit-admin-family",
      sessionId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const organization = await Organization.create({
      name: "Audit Organization",
      slug: "audit-organization",
      createdBy: actor._id,
    });
    const user = await User.create({
      email: "audit-customer@example.com",
      password: "hashed-password",
      isEmailVerified: true,
      role: UserRole.CUSTOMER,
      organizationId: organization._id,
    });
    const token = generateAccessToken({
      userId: actor._id.toString(),
      role: UserRole.SUPER_ADMIN,
      sessionId,
    });

    const response = await request(app)
      .patch(`/api/users/${user._id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ organizationId: organization._id.toString() });

    assert.equal(response.status, 200, response.body.message);
    const audit = await AuditLog.findOne({
      action: "user.updated",
      targetId: user._id.toString(),
    });
    assert.equal(audit?.organizationId?.toString(), organization._id.toString());
  });

  it("creates a booking for a verified customer", async () => {
    const seeded = await seedSellableTicket(`api-${Date.now()}`);
    const login = await request(app).post("/api/auth/login").send({
      email: seeded.email,
      password: seeded.password,
    });
    assert.equal(login.status, 200);
    const token = login.body.data.accessToken as string;

    const created = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${token}`)
      .send({
        eventId: seeded.eventId,
        items: [{ ticketId: seeded.ticketId, quantity: 1 }],
      });
    assert.equal(created.status, 201);
    assert.equal(created.body.data.totalAmount, 500);

    const mine = await request(app).get("/api/bookings/me").set("Authorization", `Bearer ${token}`);
    assert.equal(mine.status, 200);
    assert.equal(mine.body.data.length, 1);
  });

  it("signs in with a one-time code", async () => {
    const seeded = await seedSellableTicket(`otp-${Date.now()}`);
    const requested = await request(app).post("/api/auth/otp/request").send({ email: seeded.email });
    assert.equal(requested.status, 200);
    assert.equal(requested.body.data.otp, undefined);

    const wrong = await request(app)
      .post("/api/auth/otp/login")
      .send({ email: seeded.email, otp: "000000" });
    assert.equal(wrong.status, 401);

    const stored = await Otp.findOne({ userId: seeded.userId });
    assert.ok(stored?.otp);

    const login = await request(app)
      .post("/api/auth/otp/login")
      .send({ email: seeded.email, otp: stored.otp });
    assert.equal(login.status, 200);
    assert.equal(typeof login.body.data.accessToken, "string");
  });
});
