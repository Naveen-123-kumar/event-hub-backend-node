import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { AccessTokenPayload } from "../utils/jwt";
import { RefreshToken, User } from "../modules/auth/auth.model";

/** Attach req.user when a valid Bearer token is present; otherwise continue anonymously. */
export const optionalAuthenticate = async (
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authorization = req.headers.authorization;
    if (!authorization) {
      next();
      return;
    }

    const [type, token] = authorization.split(" ");
    if (type !== "Bearer" || !token) {
      next();
      return;
    }

    const decoded = jwt.verify(token, env.jwtSecret) as AccessTokenPayload;
    const user = await User.findById(decoded.userId).select(
      "_id email role organizationId",
    );
    if (user) {
      if (decoded.sessionId) {
        const activeSession = await RefreshToken.findOne({
          sessionId: decoded.sessionId,
          userId: user._id,
          expiresAt: { $gt: new Date() },
          revokedAt: null,
          replacedByTokenId: null,
        });
        if (!activeSession) {
          next();
          return;
        }
      } else {
        const activeSession = await RefreshToken.findOne({
          userId: user._id,
          expiresAt: { $gt: new Date() },
          revokedAt: null,
          replacedByTokenId: null,
        });
        if (!activeSession) {
          next();
          return;
        }
      }
      req.user = {
        id: user._id.toString(),
        email: user.email,
        role: user.role,
        organizationId: user.organizationId?.toString(),
      };
    }
  } catch {
    /* anonymous catalogue access */
  }
  next();
};
