import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import { after, before, beforeEach, describe, it } from "node:test";
import { RefreshToken, User } from "../../modules/auth/auth.model";
import { UserRole } from "../../modules/auth/auth.types";
import { loginUser } from "../../modules/auth/auth.service";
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

  it("skips OTP when the password is valid and a refresh session is active", async () => {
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
      expiresAt: new Date(Date.now() + 60_000),
    });

    const result = await loginUser({
      email: "active-session@example.com",
      password,
    });

    assert.equal(result.sessionAlreadyActive, true);
    assert.equal(result.email, "active-session@example.com");
    assert.ok("accessToken" in result && result.accessToken);
    assert.ok("refreshToken" in result && result.refreshToken);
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
});
