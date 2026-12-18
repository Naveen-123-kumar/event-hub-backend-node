import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { Types } from "mongoose";
import request from "supertest";
import app from "../../app";
import { RefreshToken, User } from "../../modules/auth/auth.model";
import { UserRole } from "../../modules/auth/auth.types";
import { Notification } from "../../notifications/notification.model";
import { SupportTicket } from "../../support/support.model";
import { updateSupportTicket } from "../../support/support.service";
import { generateAccessToken } from "../../utils/jwt";
import { clearTestMongo, connectTestMongo, disconnectTestMongo } from "../helpers/mongo";

describe("notification ownership and support assignment", () => {
  before(connectTestMongo);
  beforeEach(clearTestMongo);
  after(disconnectTestMongo);

  it("counts and marks only the authenticated user's unread notifications", async () => {
    const user = await User.create({ email: "inbox@example.com", password: "password1", role: UserRole.CUSTOMER });
    const other = await User.create({ email: "other-inbox@example.com", password: "password1", role: UserRole.CUSTOMER });
    await RefreshToken.create({
      userId: user._id,
      token: "inbox-refresh",
      familyId: "inbox-family",
      sessionId: "inbox-session",
      expiresAt: new Date(Date.now() + 60_000),
    });
    const token = generateAccessToken({ userId: user._id.toString(), role: UserRole.CUSTOMER, sessionId: "inbox-session" });
    const auth = `Bearer ${token}`;
    const notifications = await Notification.create([
      { userId: user._id, title: "First", body: "First message" },
      { userId: user._id, title: "Second", body: "Second message" },
      { userId: other._id, title: "Private", body: "Other user's message" },
    ]);

    const otherId = notifications[2]._id.toString();
    assert.equal((await request(app).patch(`/api/notifications/${otherId}/read`).set("Authorization", auth)).status, 400);
    assert.equal((await request(app).delete(`/api/notifications/${otherId}`).set("Authorization", auth)).status, 400);
    assert.equal((await request(app).get("/api/notifications/unread-count").set("Authorization", auth)).body.data.count, 2);
    const marked = await request(app).patch("/api/notifications/read-all").set("Authorization", auth);
    assert.equal(marked.status, 200);
    assert.equal(marked.body.data.updated, 2);
    assert.equal((await request(app).get("/api/notifications/unread-count").set("Authorization", auth)).body.data.count, 0);
    assert.equal(await Notification.countDocuments({ userId: other._id, readAt: null }), 1);
    assert.equal((await request(app).patch("/api/notifications/read-all")).status, 401);
  });

  it("rejects cross-organization assignment by a super admin", async () => {
    const organizationId = new Types.ObjectId();
    const otherOrganizationId = new Types.ObjectId();
    const agent = await User.create({
      email: "foreign-agent@example.com",
      password: "password1",
      role: UserRole.SUPPORT_AGENT,
      organizationId: otherOrganizationId,
    });
    const ticket = await SupportTicket.create({
      userId: new Types.ObjectId(),
      organizationId,
      subject: "Private issue",
      description: "A private customer issue",
    });
    await assert.rejects(
      () => updateSupportTicket(ticket._id.toString(), { assignedTo: agent._id.toString() }, {
        id: new Types.ObjectId().toString(),
        role: UserRole.SUPER_ADMIN,
      }),
      /same organization/,
    );
    assert.equal((await SupportTicket.findById(ticket._id))?.assignedTo, undefined);
    assert.equal(await Notification.countDocuments({ userId: agent._id }), 0);
  });

  it("allows a super admin to assign an agent from the ticket's organization", async () => {
    const organizationId = new Types.ObjectId();
    const agent = await User.create({
      email: "local-agent@example.com",
      password: "password1",
      role: UserRole.SUPPORT_AGENT,
      organizationId,
    });
    const ticket = await SupportTicket.create({
      userId: new Types.ObjectId(),
      organizationId,
      subject: "Local issue",
      description: "An issue in the same organization",
    });
    const updated = await updateSupportTicket(ticket._id.toString(), { assignedTo: agent._id.toString() }, {
      id: new Types.ObjectId().toString(),
      role: UserRole.SUPER_ADMIN,
    });
    assert.equal(updated.assignedTo?.toString(), agent._id.toString());
    let notification = await Notification.findOne({ userId: agent._id });
    for (let attempt = 0; !notification && attempt < 20; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      notification = await Notification.findOne({ userId: agent._id });
    }
    assert.ok(notification);
  });
});
