import { Request, Response } from "express";
import { ROLE_PERMISSIONS } from "../../constants/authorization";
import { UserRole } from "./auth.types";

export function getRolePermissionsController(_req: Request, res: Response) {
  const data = Object.values(UserRole).map((role) => ({
    role,
    permissions: ROLE_PERMISSIONS[role],
  }));
  return res.status(200).json({ success: true, data });
}
