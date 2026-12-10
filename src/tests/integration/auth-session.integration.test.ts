import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  ensureUserIndexes,
  Otp,
  RefreshToken,
  User,
} from "../../modules/auth/auth.model";
import { AccountStatus, UserRole } from "../../modules/auth/auth.types";
import { loginUser } from "../../modules/auth/auth.service";
import { deleteUser, updateUserStatus } from "../../modules/users/user.service";
import { clearTestMongo, connectTestMongo, disconnectTestMongo } from "../helpers/mongo";

describe("active login session integration", () => {
  before(async () => {
    await connectTestMongo();
  });

  beforeEach(async () => {
    await clearTestMongo();
  });

  after(async () => {
    await disconnectTestMongo();
  });

  it("requires OTP when the password is valid even if a refresh session is active", async () => {
    const password = "valid-password";
    const user = await User.create({
      email: "active-session@example.com",
      password: await bcrypt.hash(password, 12),
      isEmailVerified: true,
      role: UserRole.CUSTOMER,
    });

    await RefreshToken.create({
      userId: user._id,
      token: "existing-refresh-session",
      familyId: "test-family",
      sessionId: "test-session",
      expiresAt: new Date(Date.now() + 60_000),
    });

    const result = await loginUser({
      email: "active-session@example.com",
      password,
    });

    assert.equal(result.emailOtpRequired, true);
    assert.equal(result.email, "active-session@example.com");
  });

  it("never returns a session for an invalid password", async () => {
    await User.create({
      email: "invalid-password@example.com",
      password: await bcrypt.hash("valid-password", 12),
      isEmailVerified: true,
      role: UserRole.CUSTOMER,
    });

    await assert.rejects(
      () =>
        loginUser({
          email: "invalid-password@example.com",
          password: "wrong-password",
        }),
      /Invalid email or password/,
    );
  });

  it("replaces the legacy provider index and permits multiple local users without provider IDs", async () => {
    await User.collection.dropIndex("authProvider_1_providerId_1");
    await User.collection.createIndex(
      { authProvider: 1, providerId: 1 },
      {
        unique: true,
        sparse: true,
        name: "authProvider_1_providerId_1",
      },
    );

    await ensureUserIndexes();

    await User.create({
      email: "local-one@example.com",
      password: "hashed-password-one",
      authProvider: "local",
    });
    await User.create({
      email: "local-two@example.com",
      password: "hashed-password-two",
      authProvider: "local",
    });

    await User.create({
      email: "oauth-one@example.com",
      authProvider: "google",
      providerId: "google-subject-1",
    });

    await assert.rejects(
      () =>
        User.create({
          email: "oauth-two@example.com",
          authProvider: "google",
          providerId: "google-subject-1",
        }),
      (error: unknown) =>
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === 11000,
    );
  });

  it("blocks an Organization Admin and revokes their sessions and OTPs", async () => {
    const user = await User.create({
        email: "org-admin-block@example.com",
        password: "hashed-password",
        role: UserRole.ORGANIZATION_ADMIN,
    });
    await RefreshToken.create({
        userId: user._id,
        token: "org-admin-refresh-token",
        familyId: "org-admin-family",
        sessionId: "org-admin-session",
        expiresAt: new Date(Date.now() + 60_000),
    });
    await Otp.create({
        userId: user._id,
        purpose: "login",
        otp: "hashed-otp",
        expiresAt: new Date(Date.now() + 60_000),
    });

    const updated = await updateUserStatus(
        user._id.toString(),
        { accountStatus: AccountStatus.BLOCKED, reason: "Policy violation" },
        { userId: "platform-admin", role: UserRole.SUPER_ADMIN },
    );

    assert.equal(updated.accountStatus, AccountStatus.BLOCKED);
    assert.ok((await RefreshToken.findOne({ userId: user._id }))?.revokedAt);
    assert.equal(await Otp.countDocuments({ userId: user._id }), 0);
  });

  it("allows a Super Admin to delete Organization Admins and customers and revoke their sessions", async () => {
    for (const [role, suffix] of [
        [UserRole.ORGANIZATION_ADMIN, "admin"],
        [UserRole.CUSTOMER, "customer"],
    ] as const) {
        const user = await User.create({
          email: `delete-${suffix}@example.com`,
          password: "hashed-password",
          role,
        });
        await RefreshToken.create({
          userId: user._id,
          token: `delete-${suffix}-refresh-token`,
          familyId: `delete-${suffix}-family`,
          sessionId: `delete-${suffix}-session`,
          expiresAt: new Date(Date.now() + 60_000),
        });

        const deleted = await deleteUser(user._id.toString(), {
          userId: "platform-admin",
          role: UserRole.SUPER_ADMIN,
        });

        assert.equal(deleted.id, user._id.toString());
        assert.equal(await User.findById(user._id), null);
        assert.equal(await RefreshToken.countDocuments({ userId: user._id }), 0);
    }
  });
});
