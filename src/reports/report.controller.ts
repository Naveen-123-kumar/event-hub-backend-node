import { Request, Response } from "express";
import { UserRole } from "../modules/auth/auth.types";
import { organizationReport, platformReport } from "./report.service";

export const platformReportController = async (_req: Request, res: Response) => {
  try {
    const data = await platformReport();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error("Platform report generation failed", error);
    return res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to load platform report",
    });
  }
};

export const organizationReportController = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const requested =
      typeof req.query.organizationId === "string" ? req.query.organizationId : undefined;
    const organizationId =
      req.user.role === UserRole.SUPER_ADMIN ? requested || req.user.organizationId : req.user.organizationId;
    if (!organizationId) {
      return res.status(400).json({
        success: false,
        message: "organizationId is required",
      });
    }
    const data = await organizationReport(organizationId);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to load organization report",
    });
  }
};
