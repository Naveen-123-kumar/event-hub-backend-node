import assert from "node:assert/strict";
import { describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";
import { UserRole } from "../../modules/auth/auth.types";
import { generateAccessToken, generateRefreshToken } from "../../utils/jwt";

describe("jwt helpers", () => {
  it("signs an access token the auth middleware can verify", () => {
    assert.ok(env.jwtSecret, "JWT_SECRET is required to sign test tokens");
    const token = generateAccessToken({
      userId: "64b7f3c2a1d4e5f678901234",
      role: UserRole.CUSTOMER,
      sessionId: "64b7f3c2a1d4e5f678901235",
    });
    const decoded = jwt.verify(token, env.jwtSecret) as { userId: string; role: string; sessionId?: string };
    assert.equal(decoded.userId, "64b7f3c2a1d4e5f678901234");
    assert.equal(decoded.role, UserRole.CUSTOMER);
    assert.equal(decoded.sessionId, "64b7f3c2a1d4e5f678901235");
  });

  it("signs a refresh token that carries only the user id", () => {
    const token = generateRefreshToken("64b7f3c2a1d4e5f678901234");
    const decoded = jwt.verify(token, env.jwtSecret) as { userId: string; role?: string };
    assert.equal(decoded.userId, "64b7f3c2a1d4e5f678901234");
    assert.equal(decoded.role, undefined);
  });
});
