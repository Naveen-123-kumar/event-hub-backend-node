import { z } from "zod";

import { UserRole } from "../auth/auth.types";
import { AccountStatus } from "../auth/auth.types";

export const createOrganizationAdminSchema = z.object({
  email: z.string().trim().email("Invalid email address"),

  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(100, "Password cannot exceed 100 characters"),

  organizationId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, "Invalid organization ID"),
});

export const createEventManagerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email("Invalid email address"),
  phone: z.string().trim().max(30).optional(),
  password: z.string().min(8).max(100),
  organizationId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid organization ID").optional(),
});

export const createSupportAgentSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email("Invalid email address"),
  phone: z.string().trim().max(30).optional(),
  password: z.string().min(8).max(100),
  organizationId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid organization ID"),
});

export const updateEventManagerSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  email: z.string().trim().email("Invalid email address").optional(),
  phone: z.string().trim().max(30).optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: "Provide at least one field to update",
});

export const updateEventManagerAssignmentsSchema = z.object({
  eventIds: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid event ID")).max(500),
});

export const updateEventManagerStatusSchema = z.object({
  accountStatus: z.nativeEnum(AccountStatus),
  reason: z.string().trim().min(5).max(500).optional(),
}).refine((value) => value.accountStatus !== AccountStatus.BLOCKED || Boolean(value.reason), {
  message: "A reason is required when deactivating an account",
});

export const getUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),

  limit: z.coerce.number().int().min(1).max(100).default(20),

  search: z.string().trim().max(120).optional(),

  role: z.enum(Object.values(UserRole) as [UserRole, ...UserRole[]]).optional(),

  organizationId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, "Invalid organization ID")
    .optional(),
});

export const userIdSchema = z.object({
  userId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid user ID"),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  phone: z.string().trim().max(30).optional(),
  email: z.string().trim().email("Invalid email address").optional(),

  organizationId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, "Invalid organization ID")
    .nullable()
    .optional(),
});

export const updateUserRoleSchema = z.object({
  role: z.enum(Object.values(UserRole) as [UserRole, ...UserRole[]]),
});

export const updateUserStatusSchema = z.object({
  accountStatus: z.nativeEnum(AccountStatus).optional(),
  isEmailVerified: z.boolean().optional(),
  reason: z.string().trim().min(5).max(500).optional(),
}).refine((value) => value.accountStatus !== undefined || value.isEmailVerified !== undefined, {
  message: "Provide an account status or email verification value",
}).refine((value) => value.accountStatus !== AccountStatus.BLOCKED || Boolean(value.reason), {
  message: "A reason is required when blocking an account",
});
