import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import request from "supertest";
import app from "../../app";
import { AuditLog } from "../../audit/audit.model";
import { Booking } from "../../bookings/booking.model";
import { BookingStatus, PaymentStatus } from "../../bookings/booking.types";
import { Otp, RefreshToken, User } from "../../modules/auth/auth.model";
import { UserRole } from "../../modules/auth/auth.types";
import { Organization } from "../../modules/organizations/organization.model";
import { OrganizationStatus } from "../../modules/organizations/organization.types";
import { Event } from "../../modules/events/event.model";
import { EventStatus } from "../../modules/events/event.types";
import { Ticket } from "../../tickets/ticket.model";
import { TicketStatus } from "../../tickets/ticket.types";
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

  it("searches records without crossing organization boundaries", async () => {
      const creator = await User.create({
        email: "search-creator@example.com",
        password: "hashed-password",
        isEmailVerified: true,
        role: UserRole.SUPER_ADMIN,
      });
      const organization = await Organization.create({
        name: "Search Organization",
        slug: "search-organization",
        status: OrganizationStatus.ACTIVE,
        createdBy: creator._id,
      });
      const otherOrganization = await Organization.create({
        name: "Other Search Organization",
        slug: "other-search-organization",
        status: OrganizationStatus.ACTIVE,
        createdBy: creator._id,
      });
      const actor = await User.create({
        email: "search-admin@example.com",
        password: "hashed-password",
        isEmailVerified: true,
        role: UserRole.ORGANIZATION_ADMIN,
        organizationId: organization._id,
      });
      await User.create({
        name: "Jamie Jazz",
        email: "jamie-jazz@example.com",
        password: "hashed-password",
        isEmailVerified: true,
        role: UserRole.EVENT_MANAGER,
        organizationId: organization._id,
      });
      await User.create({
        name: "Jamie Jazz Other",
        email: "jamie-other@example.com",
        password: "hashed-password",
        isEmailVerified: true,
        role: UserRole.EVENT_MANAGER,
        organizationId: otherOrganization._id,
      });
      const ownEvent = await Event.create({
        title: "Jazz Festival",
        venue: "Main Hall",
        city: "Hyderabad",
        startDate: new Date("2027-01-01T10:00:00.000Z"),
        endDate: new Date("2027-01-01T12:00:00.000Z"),
        capacity: 100,
        organizationId: organization._id,
        createdBy: actor._id,
        status: EventStatus.DRAFT,
      });
      await Event.create({
        title: "Jazz Festival Other",
        venue: "Other Hall",
        city: "Mumbai",
        startDate: new Date("2027-01-02T10:00:00.000Z"),
        endDate: new Date("2027-01-02T12:00:00.000Z"),
        capacity: 100,
        organizationId: otherOrganization._id,
        createdBy: creator._id,
        status: EventStatus.DRAFT,
      });
      await Booking.create({
        bookingNumber: "BK-SEARCH-OWN",
        userId: actor._id,
        organizationId: organization._id,
        eventId: ownEvent._id,
        items: [{
          ticketId: new Event()._id,
          ticketName: "General",
          quantity: 1,
          unitPrice: 10,
          totalPrice: 10,
        }],
        totalAmount: 10,
        status: BookingStatus.CONFIRMED,
        paymentStatus: PaymentStatus.SUCCESS,
        expiresAt: new Date(Date.now() + 60_000),
      });

      const sessionId = "search-admin-session";
      await RefreshToken.create({
        userId: actor._id,
        token: "search-admin-refresh-token",
        familyId: "search-admin-family",
        sessionId,
        expiresAt: new Date(Date.now() + 60_000),
      });
      const token = generateAccessToken({
        userId: actor._id.toString(),
        role: UserRole.ORGANIZATION_ADMIN,
        organizationId: organization._id.toString(),
        sessionId,
      });
      const authorization = `Bearer ${token}`;

      const managers = await request(app)
        .get("/api/users/event-managers?page=1&limit=20&search=jamie")
        .set("Authorization", authorization);
      assert.equal(managers.status, 200, managers.body.message);
      assert.equal(managers.body.data.length, 1);
      assert.equal(managers.body.data[0].email, "jamie-jazz@example.com");

      const events = await request(app)
        .get("/api/events?page=1&limit=20&q=Jazz")
        .set("Authorization", authorization);
      assert.equal(events.status, 200, events.body.message);
      assert.equal(events.body.data.length, 1);
      assert.equal(events.body.data[0]._id, ownEvent._id.toString());

      const bookings = await request(app)
        .get("/api/bookings?page=1&limit=20&q=Jazz")
        .set("Authorization", authorization);
      assert.equal(bookings.status, 200, bookings.body.message);
      assert.equal(bookings.body.data.length, 1);
      assert.equal(bookings.body.data[0].eventTitle, "Jazz Festival");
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

  it("denies Organization Admins access to the Organization Admin creation API", async () => {
    const actor = await User.create({
      email: "restricted-admin@example.com",
      password: "hashed-password",
      isEmailVerified: true,
      role: UserRole.ORGANIZATION_ADMIN,
    });
    const sessionId = "restricted-admin-session";
    await RefreshToken.create({
      userId: actor._id,
      token: "restricted-admin-refresh-token",
      familyId: "restricted-admin-family",
      sessionId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const token = generateAccessToken({
      userId: actor._id.toString(),
      role: UserRole.ORGANIZATION_ADMIN,
      sessionId,
    });

    const response = await request(app)
      .post("/api/users/organization-admin")
      .set("Authorization", `Bearer ${token}`)
      .send({
        email: "peer-admin@example.com",
        password: "strong-password",
        organizationId: "64b7f3c2a1d4e5f678901234",
      });

    assert.equal(response.status, 403);
  });

  it("creates Event Managers in the acting Organization Admin's organization", async () => {
    const actor = await User.create({
      email: "manager-owner@example.com",
      password: "hashed-password",
      isEmailVerified: true,
      role: UserRole.ORGANIZATION_ADMIN,
    });
    const organization = await Organization.create({
      name: "Manager Owner Organization",
      slug: "manager-owner-organization",
      status: OrganizationStatus.ACTIVE,
      createdBy: actor._id,
    });
    await User.updateOne({ _id: actor._id }, { $set: { organizationId: organization._id } });
    const sessionId = "manager-owner-session";
    await RefreshToken.create({
      userId: actor._id,
      token: "manager-owner-refresh-token",
      familyId: "manager-owner-family",
      sessionId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const token = generateAccessToken({
      userId: actor._id.toString(),
      role: UserRole.ORGANIZATION_ADMIN,
      organizationId: organization._id.toString(),
      sessionId,
    });

    const created = await request(app)
      .post("/api/users/event-managers")
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "Morgan Manager",
        email: "morgan.manager@example.com",
        phone: "555-0101",
        password: "event-manager-password",
      });

    assert.equal(created.status, 201, created.body.message);
    const manager = await User.findById(created.body.data.id);
    assert.equal(manager?.role, UserRole.EVENT_MANAGER);
    assert.equal(manager?.organizationId?.toString(), organization._id.toString());
    assert.equal(manager?.name, "Morgan Manager");

    const listed = await request(app)
      .get("/api/users/event-managers")
      .set("Authorization", `Bearer ${token}`);
    assert.equal(listed.status, 200, listed.body.message);
    assert.deepEqual(listed.body.data.map((user: { email: string }) => user.email), [
      "morgan.manager@example.com",
    ]);

    const event = await Event.create({
      title: "Organization Manager Event",
      organizationId: organization._id,
      createdBy: actor._id,
      venue: "Venue",
      city: "City",
      startDate: new Date(Date.now() + 86_400_000),
      endDate: new Date(Date.now() + 90_000_000),
      capacity: 100,
    });
    const assigned = await request(app)
      .put(`/api/users/event-managers/${manager?._id}/events`)
      .set("Authorization", `Bearer ${token}`)
      .send({ eventIds: [event._id.toString()] });
    assert.equal(assigned.status, 200, assigned.body.message);
    assert.deepEqual(assigned.body.data.eventIds, [event._id.toString()]);

    const edited = await request(app)
      .patch(`/api/users/event-managers/${manager?._id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Morgan Updated", phone: "555-0102" });
    assert.equal(edited.status, 200, edited.body.message);
    assert.equal(edited.body.data.name, "Morgan Updated");

    const deactivated = await request(app)
      .patch(`/api/users/event-managers/${manager?._id}/status`)
      .set("Authorization", `Bearer ${token}`)
      .send({ accountStatus: "blocked", reason: "Organization policy" });
    assert.equal(deactivated.status, 200, deactivated.body.message);
    assert.equal(deactivated.body.data.accountStatus, "blocked");

    const activated = await request(app)
      .patch(`/api/users/event-managers/${manager?._id}/status`)
      .set("Authorization", `Bearer ${token}`)
      .send({ accountStatus: "active" });
    assert.equal(activated.status, 200, activated.body.message);
    assert.equal(activated.body.data.accountStatus, "active");
  });

  it("prevents Event Manager assignment across organization boundaries", async () => {
    const actor = await User.create({
      email: "assignment-admin@example.com",
      password: "hashed-password",
      isEmailVerified: true,
      role: UserRole.ORGANIZATION_ADMIN,
    });
    const organization = await Organization.create({
      name: "Assignment Organization",
      slug: "assignment-organization",
      status: OrganizationStatus.ACTIVE,
      createdBy: actor._id,
    });
    const otherOrganization = await Organization.create({
      name: "Other Assignment Organization",
      slug: "other-assignment-organization",
      status: OrganizationStatus.ACTIVE,
      createdBy: actor._id,
    });
    await User.updateOne({ _id: actor._id }, { $set: { organizationId: organization._id } });
    const manager = await User.create({
      name: "Assigned Manager",
      email: "assigned-manager@example.com",
      password: "hashed-password",
      isEmailVerified: true,
      role: UserRole.EVENT_MANAGER,
      organizationId: organization._id,
    });
    const event = await Event.create({
      title: "Other Organization Event",
      organizationId: otherOrganization._id,
      createdBy: actor._id,
      venue: "Venue",
      city: "City",
      startDate: new Date(Date.now() + 86_400_000),
      endDate: new Date(Date.now() + 90_000_000),
      capacity: 100,
    });
    const sessionId = "assignment-admin-session";
    await RefreshToken.create({
      userId: actor._id,
      token: "assignment-admin-refresh-token",
      familyId: "assignment-admin-family",
      sessionId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const token = generateAccessToken({
      userId: actor._id.toString(),
      role: UserRole.ORGANIZATION_ADMIN,
      organizationId: organization._id.toString(),
      sessionId,
    });

    const response = await request(app)
      .put(`/api/users/event-managers/${manager._id}/events`)
      .set("Authorization", `Bearer ${token}`)
      .send({ eventIds: [event._id.toString()] });

    assert.equal(response.status, 403);
    assert.deepEqual((await User.findById(manager._id))?.assignedEventIds, []);
  });

  it("validates ticket sale timestamps on create, update, and event rescheduling", async () => {
    const actor = await User.create({
      email: "ticket-dates-admin@example.com",
      password: "hashed-password",
      isEmailVerified: true,
      role: UserRole.ORGANIZATION_ADMIN,
    });
    const organization = await Organization.create({
      name: "Ticket Dates Organization",
      slug: "ticket-dates-organization",
      status: OrganizationStatus.ACTIVE,
      createdBy: actor._id,
    });
    await User.updateOne({ _id: actor._id }, { $set: { organizationId: organization._id } });

    const sessionId = "ticket-dates-admin-session";
    await RefreshToken.create({
      userId: actor._id,
      token: "ticket-dates-admin-refresh-token",
      familyId: "ticket-dates-admin-family",
      sessionId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const token = generateAccessToken({
      userId: actor._id.toString(),
      role: UserRole.ORGANIZATION_ADMIN,
      organizationId: organization._id.toString(),
      sessionId,
    });

    const saleYear = new Date().getUTCFullYear() + 1;
    const saleStartDate = new Date(Date.UTC(saleYear, 11, 25, 3, 30));
    const saleEndDate = new Date(Date.UTC(saleYear, 11, 31, 17, 30));
    const eventStartDate = new Date(Date.UTC(saleYear + 1, 0, 1, 4, 30));
    const eventEndDate = new Date(eventStartDate.getTime() + 3_600_000);

    const eventResponse = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${token}`)
      .send({
        title: "New Year Event",
        venue: "Main hall",
        city: "Hyderabad",
        startDate: eventStartDate.toISOString(),
        endDate: eventEndDate.toISOString(),
        capacity: 100,
      });
    assert.equal(eventResponse.status, 201, eventResponse.body.message);
    const eventId = eventResponse.body.data._id as string;

    const ticketResponse = await request(app)
      .post(`/api/tickets/events/${eventId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "General admission",
        price: 10,
        quantity: 50,
        saleStartDate: saleStartDate.toISOString(),
        saleEndDate: saleEndDate.toISOString(),
      });
    assert.equal(ticketResponse.status, 201, ticketResponse.body.message);
    const savedTicket = await Ticket.findById(ticketResponse.body.data._id);
    assert.equal(savedTicket?.saleStartDate.toISOString(), saleStartDate.toISOString());
    assert.equal(savedTicket?.saleEndDate.toISOString(), saleEndDate.toISOString());

    const updatedSaleEnd = new Date(saleEndDate.getTime() - 60_000);
    const validTicketUpdate = await request(app)
      .patch(`/api/tickets/${savedTicket?._id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ saleEndDate: updatedSaleEnd.toISOString() });
    assert.equal(validTicketUpdate.status, 200, validTicketUpdate.body.message);
    assert.equal(
      (await Ticket.findById(savedTicket?._id))?.saleEndDate.toISOString(),
      updatedSaleEnd.toISOString(),
    );

    const saleEndAtEventStart = await request(app)
      .post(`/api/tickets/events/${eventId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "Exact-boundary ticket",
        price: 10,
        quantity: 10,
        saleStartDate: saleStartDate.toISOString(),
        saleEndDate: eventStartDate.toISOString(),
      });
    assert.equal(saleEndAtEventStart.status, 400);
    assert.match(saleEndAtEventStart.body.message, /before the event starts/i);

    const saleEndAfterEventStart = await request(app)
      .post(`/api/tickets/events/${eventId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "Late ticket",
        price: 10,
        quantity: 10,
        saleStartDate: saleStartDate.toISOString(),
        saleEndDate: new Date(eventStartDate.getTime() + 60_000).toISOString(),
      });
    assert.equal(saleEndAfterEventStart.status, 400);

    const saleStartInPast = await request(app)
      .post(`/api/tickets/events/${eventId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "Past start ticket",
        price: 10,
        quantity: 10,
        saleStartDate: new Date(Date.now() - 60_000).toISOString(),
        saleEndDate: saleEndDate.toISOString(),
      });
    assert.equal(saleStartInPast.status, 400);
    assert.match(saleStartInPast.body.message, /cannot start in the past/i);

    const pastSaleStartUpdate = await request(app)
      .patch(`/api/tickets/${savedTicket?._id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ saleStartDate: new Date(Date.now() - 60_000).toISOString() });
    assert.equal(pastSaleStartUpdate.status, 400);
    assert.match(pastSaleStartUpdate.body.message, /cannot start in the past/i);

    const invalidTicketUpdate = await request(app)
      .patch(`/api/tickets/${savedTicket?._id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ saleEndDate: eventStartDate.toISOString() });
    assert.equal(invalidTicketUpdate.status, 400);

    const laterEventStart = new Date(eventStartDate.getTime() + 86_400_000);
    const validEventUpdate = await request(app)
      .patch(`/api/events/${eventId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        startDate: laterEventStart.toISOString(),
        endDate: new Date(eventEndDate.getTime() + 86_400_000).toISOString(),
      });
    assert.equal(validEventUpdate.status, 200, validEventUpdate.body.message);

    const invalidEventUpdate = await request(app)
      .patch(`/api/events/${eventId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ startDate: updatedSaleEnd.toISOString() });
    assert.equal(invalidEventUpdate.status, 400);
    assert.match(invalidEventUpdate.body.message, /ticket sale must end before/i);
  });

  it("enforces event CRUD scope and stops bookings after unpublishing or cancellation", async () => {
    const superAdmin = await User.create({
      email: "crud-super-admin@example.com",
      password: "hashed-password",
      isEmailVerified: true,
      role: UserRole.SUPER_ADMIN,
    });
    const firstOrganization = await Organization.create({
      name: "CRUD First Organization",
      slug: "crud-first-organization",
      status: OrganizationStatus.ACTIVE,
      createdBy: superAdmin._id,
    });
    const secondOrganization = await Organization.create({
      name: "CRUD Second Organization",
      slug: "crud-second-organization",
      status: OrganizationStatus.ACTIVE,
      createdBy: superAdmin._id,
    });
    const organizationAdmin = await User.create({
      email: "crud-org-admin@example.com",
      password: "hashed-password",
      isEmailVerified: true,
      role: UserRole.ORGANIZATION_ADMIN,
      organizationId: firstOrganization._id,
    });
    const customer = await User.create({
      email: "crud-customer@example.com",
      password: "hashed-password",
      isEmailVerified: true,
      role: UserRole.CUSTOMER,
    });

    async function createActorToken(
      user: typeof superAdmin,
      role: UserRole,
      organizationId?: string,
      sessionId = `${role}-${user._id.toString()}`,
    ) {
      await RefreshToken.create({
        userId: user._id,
        token: `${sessionId}-refresh`,
        familyId: `${sessionId}-family`,
        sessionId,
        expiresAt: new Date(Date.now() + 60_000),
      });
      return generateAccessToken({
        userId: user._id.toString(),
        role,
        organizationId,
        sessionId,
      });
    }

    const superToken = await createActorToken(superAdmin, UserRole.SUPER_ADMIN);
    const orgToken = await createActorToken(
      organizationAdmin,
      UserRole.ORGANIZATION_ADMIN,
      firstOrganization._id.toString(),
    );
    const customerToken = await createActorToken(customer, UserRole.CUSTOMER);
    const startDate = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
    const endDate = new Date(startDate.getTime() + 3_600_000);

    const ownEvent = await Event.create({
      title: "Organization Event",
      organizationId: firstOrganization._id,
      createdBy: organizationAdmin._id,
      venue: "First Hall",
      city: "Hyderabad",
      startDate,
      endDate,
      capacity: 100,
      status: EventStatus.DRAFT,
    });
    const otherEvent = await Event.create({
      title: "Platform Event",
      organizationId: secondOrganization._id,
      createdBy: superAdmin._id,
      venue: "Second Hall",
      city: "Bengaluru",
      startDate,
      endDate,
      capacity: 100,
      status: EventStatus.DRAFT,
    });
    const ticket = await Ticket.create({
      eventId: ownEvent._id,
      organizationId: firstOrganization._id,
      name: "General Admission",
      price: 100,
      quantity: 10,
      availableQuantity: 10,
      saleStartDate: new Date(Date.now() - 60_000),
      saleEndDate: new Date(startDate.getTime() - 60_000),
      status: TicketStatus.ACTIVE,
    });

    const orgEvents = await request(app)
      .get("/api/events")
      .set("Authorization", `Bearer ${orgToken}`);
    assert.equal(orgEvents.status, 200);
    assert.deepEqual(orgEvents.body.data.map((event: { _id: string }) => event._id), [ownEvent._id.toString()]);

    const superEvents = await request(app)
      .get("/api/events")
      .set("Authorization", `Bearer ${superToken}`);
    assert.equal(superEvents.status, 200);
    assert.equal(superEvents.body.data.length, 2);

    const ownEdit = await request(app)
      .patch(`/api/events/${ownEvent._id}`)
      .set("Authorization", `Bearer ${orgToken}`)
      .send({ title: "Updated Organization Event" });
    assert.equal(ownEdit.status, 200, ownEdit.body.message);

    const crossOrganizationEdit = await request(app)
      .patch(`/api/events/${otherEvent._id}`)
      .set("Authorization", `Bearer ${orgToken}`)
      .send({ title: "Unauthorized edit" });
    assert.equal(crossOrganizationEdit.status, 403);

    const superAdminEdit = await request(app)
      .patch(`/api/events/${otherEvent._id}`)
      .set("Authorization", `Bearer ${superToken}`)
      .send({ title: "Super Admin update" });
    assert.equal(superAdminEdit.status, 200, superAdminEdit.body.message);

    const crossOrganizationPublish = await request(app)
      .patch(`/api/events/${otherEvent._id}/publish`)
      .set("Authorization", `Bearer ${orgToken}`);
    assert.equal(crossOrganizationPublish.status, 403);

    const superAdminPublish = await request(app)
      .patch(`/api/events/${otherEvent._id}/publish`)
      .set("Authorization", `Bearer ${superToken}`);
    assert.equal(superAdminPublish.status, 200, superAdminPublish.body.message);
    const superAdminUnpublish = await request(app)
      .patch(`/api/events/${otherEvent._id}/unpublish`)
      .set("Authorization", `Bearer ${superToken}`);
    assert.equal(superAdminUnpublish.status, 200, superAdminUnpublish.body.message);
    const superAdminRepublish = await request(app)
      .patch(`/api/events/${otherEvent._id}/publish`)
      .set("Authorization", `Bearer ${superToken}`);
    assert.equal(superAdminRepublish.status, 200, superAdminRepublish.body.message);
    const superAdminCancel = await request(app)
      .patch(`/api/events/${otherEvent._id}/status`)
      .set("Authorization", `Bearer ${superToken}`)
      .send({ status: EventStatus.CANCELLED });
    assert.equal(superAdminCancel.status, 200, superAdminCancel.body.message);

    const customerEdit = await request(app)
      .patch(`/api/events/${ownEvent._id}`)
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ title: "Customer update" });
    assert.equal(customerEdit.status, 403);

    const publish = await request(app)
      .patch(`/api/events/${ownEvent._id}/publish`)
      .set("Authorization", `Bearer ${orgToken}`);
    assert.equal(publish.status, 200, publish.body.message);

    const bookingWhilePublished = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        eventId: ownEvent._id.toString(),
        items: [{ ticketId: ticket._id.toString(), quantity: 1 }],
      });
    assert.equal(bookingWhilePublished.status, 201, bookingWhilePublished.body.message);

    const unpublish = await request(app)
      .patch(`/api/events/${ownEvent._id}/unpublish`)
      .set("Authorization", `Bearer ${orgToken}`);
    assert.equal(unpublish.status, 200, unpublish.body.message);

    const bookingWhileUnpublished = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        eventId: ownEvent._id.toString(),
        items: [{ ticketId: ticket._id.toString(), quantity: 1 }],
      });
    assert.equal(bookingWhileUnpublished.status, 400);

    const republish = await request(app)
      .patch(`/api/events/${ownEvent._id}/publish`)
      .set("Authorization", `Bearer ${orgToken}`);
    assert.equal(republish.status, 200, republish.body.message);
    const cancel = await request(app)
      .patch(`/api/events/${ownEvent._id}/status`)
      .set("Authorization", `Bearer ${orgToken}`)
      .send({ status: EventStatus.CANCELLED });
    assert.equal(cancel.status, 200, cancel.body.message);

    const editCancelled = await request(app)
      .patch(`/api/events/${ownEvent._id}`)
      .set("Authorization", `Bearer ${orgToken}`)
      .send({ title: "Cancelled edit" });
    assert.equal(editCancelled.status, 400);
    assert.match(editCancelled.body.message, /cancelled events cannot be edited/i);

    const publishCancelled = await request(app)
      .patch(`/api/events/${ownEvent._id}/publish`)
      .set("Authorization", `Bearer ${orgToken}`);
    assert.equal(publishCancelled.status, 400);

    const bookingWhileCancelled = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        eventId: ownEvent._id.toString(),
        items: [{ ticketId: ticket._id.toString(), quantity: 1 }],
      });
    assert.equal(bookingWhileCancelled.status, 400);
  });

  it("limits Event Managers to assigned events and their tickets and registrations", async () => {
    const actor = await User.create({
      email: "assigned-manager-access@example.com",
      password: "hashed-password",
      isEmailVerified: true,
      role: UserRole.EVENT_MANAGER,
    });
    const organization = await Organization.create({
      name: "Assigned Access Organization",
      slug: "assigned-access-organization",
      status: OrganizationStatus.ACTIVE,
      createdBy: actor._id,
    });
    const otherOrganization = await Organization.create({
      name: "Unassigned Access Organization",
      slug: "unassigned-access-organization",
      status: OrganizationStatus.ACTIVE,
      createdBy: actor._id,
    });
    const eventData = {
      createdBy: actor._id,
      venue: "Venue",
      city: "City",
      startDate: new Date(Date.now() + 86_400_000),
      endDate: new Date(Date.now() + 90_000_000),
      capacity: 100,
    };
    const [assignedEvent, unassignedEvent, otherOrganizationEvent] = await Promise.all([
      Event.create({ ...eventData, title: "Assigned Event", organizationId: organization._id }),
      Event.create({ ...eventData, title: "Unassigned Event", organizationId: organization._id }),
      Event.create({ ...eventData, title: "Other Organization Event", organizationId: otherOrganization._id }),
    ]);
    await User.updateOne(
      { _id: actor._id },
      {
        $set: {
          organizationId: organization._id,
          assignedEventIds: [assignedEvent._id],
        },
      },
    );
    const tickets = await Ticket.create([
      {
        eventId: assignedEvent._id,
        organizationId: organization._id,
        name: "Assigned Ticket",
        price: 10,
        quantity: 10,
        availableQuantity: 10,
        saleStartDate: new Date(Date.now() - 86_400_000),
        saleEndDate: new Date(Date.now() + 90_000_000),
      },
      {
        eventId: unassignedEvent._id,
        organizationId: organization._id,
        name: "Unassigned Ticket",
        price: 10,
        quantity: 10,
        availableQuantity: 10,
        saleStartDate: new Date(Date.now() - 86_400_000),
        saleEndDate: new Date(Date.now() + 90_000_000),
      },
    ]);
    const sessionId = "assigned-manager-access-session";
    await RefreshToken.create({
      userId: actor._id,
      token: "assigned-manager-access-refresh-token",
      familyId: "assigned-manager-access-family",
      sessionId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const token = generateAccessToken({
      userId: actor._id.toString(),
      role: UserRole.EVENT_MANAGER,
      organizationId: organization._id.toString(),
      sessionId,
    });

    const listed = await request(app)
      .get("/api/events?limit=50")
      .set("Authorization", `Bearer ${token}`);
    assert.equal(listed.status, 200);
    assert.deepEqual(listed.body.data.map((event: { _id: string }) => event._id), [
      assignedEvent._id.toString(),
    ]);

    const assigned = await request(app)
      .get(`/api/events/${assignedEvent._id}`)
      .set("Authorization", `Bearer ${token}`);
    assert.equal(assigned.status, 200);
    for (const event of [unassignedEvent, otherOrganizationEvent]) {
      const denied = await request(app)
        .get(`/api/events/${event._id}`)
        .set("Authorization", `Bearer ${token}`);
      assert.equal(denied.status, 403);
    }

    const updateDenied = await request(app)
      .patch(`/api/events/${unassignedEvent._id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "Not Allowed" });
    assert.equal(updateDenied.status, 403);

    const registrationsDenied = await request(app)
      .get(`/api/events/${unassignedEvent._id}/registrations`)
      .set("Authorization", `Bearer ${token}`);
    assert.equal(registrationsDenied.status, 403);

    const assignedTickets = await request(app)
      .get(`/api/tickets/events/${assignedEvent._id}`)
      .set("Authorization", `Bearer ${token}`);
    assert.equal(assignedTickets.status, 200);
    const unassignedTickets = await request(app)
      .get(`/api/tickets/events/${unassignedEvent._id}`)
      .set("Authorization", `Bearer ${token}`);
    assert.equal(unassignedTickets.status, 403);
    const ticketDenied = await request(app)
      .patch(`/api/tickets/${tickets[1]._id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Not Allowed" });
    assert.equal(ticketDenied.status, 403);

    const createdEvent = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${token}`)
      .send({
        title: "Manager Created Event",
        venue: "Venue",
        city: "City",
        startDate: new Date(Date.now() + 100_000_000).toISOString(),
        endDate: new Date(Date.now() + 110_000_000).toISOString(),
        capacity: 50,
      });
    assert.equal(createdEvent.status, 201, createdEvent.body.message);
    const reloadedManager = await User.findById(actor._id);
    assert.ok(
      reloadedManager?.assignedEventIds?.some(
        (id) => id.toString() === createdEvent.body.data._id,
      ),
    );

    const superAdmin = await User.create({
      email: "event-access-super-admin@example.com",
      password: "hashed-password",
      isEmailVerified: true,
      role: UserRole.SUPER_ADMIN,
    });
    const superAdminSessionId = "event-access-super-admin-session";
    await RefreshToken.create({
      userId: superAdmin._id,
      token: "event-access-super-admin-refresh-token",
      familyId: "event-access-super-admin-family",
      sessionId: superAdminSessionId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const superAdminToken = generateAccessToken({
      userId: superAdmin._id.toString(),
      role: UserRole.SUPER_ADMIN,
      sessionId: superAdminSessionId,
    });
    const platformWideEvent = await request(app)
      .get(`/api/events/${otherOrganizationEvent._id}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(platformWideEvent.status, 200);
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
