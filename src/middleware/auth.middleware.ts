import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { AccessTokenPayload } from "../utils/jwt";
import { RefreshToken, User } from "../modules/auth/auth.model";
import { AccountStatus } from "../modules/auth/auth.types";
import { OrganizationStatus } from "../modules/organizations/organization.types";
import { Organization } from "../modules/organizations/organization.model";

export const authenticate = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authorization = req.headers.authorization;
    if (!authorization) {
      res.status(401).json({
        success: false,
        message: "Authentication required",
      });
      return;
    }

    const [type, token] = authorization.split(" ");
    if (type !== "Bearer" || !token) {
      res.status(401).json({
        success: false,
        message: "Invalid authorization header",
      });
      return;
    }

    const decoded = jwt.verify(token, env.jwtSecret) as AccessTokenPayload;
    const user = await User.findById(decoded.userId).select(
      "_id email role organizationId accountStatus",
    );

    if (!user) {
      res.status(401).json({
        success: false,
        message: "User not found",
      });
      return;
    }
    if (user.accountStatus === AccountStatus.BLOCKED) {
      res.status(401).json({
        success: false,
        message: "Account is blocked",
        code: "ACCOUNT_BLOCKED",
      });
      return;
    }
    if (user.role !== "super_admin" && user.organizationId) {
      const organization = await Organization.findById(user.organizationId).select("status");
      if (!organization || organization.status !== OrganizationStatus.ACTIVE) {
        res.status(403).json({
          success: false,
          message: "Organization account is not active",
          code: "ORGANIZATION_INACTIVE",
        });
        return;
      }
    }

    if (decoded.sessionId) {
      const activeSession = await RefreshToken.findOne({
        sessionId: decoded.sessionId,
        userId: user._id,
        expiresAt: { $gt: new Date() },
        revokedAt: null,
        replacedByTokenId: null,
      });
      if (!activeSession) {
        res.status(401).json({
          success: false,
          message: "Session expired or revoked",
          code: "SESSION_EXPIRED",
        });
        return;
      }
    } else {
      const activeSession = await RefreshToken.findOne({
        userId: user._id,
        expiresAt: { $gt: new Date() },
      });
      if (!activeSession) {
        res.status(401).json({
          success: false,
          message: "Session expired or revoked",
          code: "SESSION_EXPIRED",
        });
        return;
      }
    }

    req.user = {
      id: user._id.toString(),
      email: user.email,
      role: user.role,
      organizationId: user.organizationId?.toString(),
    };

    next();
  } catch {
    res.status(401).json({
      success: false,
      message: "Invalid or expired token",
    });
  }
};
