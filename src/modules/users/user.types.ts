import { AccountStatus, UserRole } from "../auth/auth.types";

export interface CreateOrganizationAdminInput {
  email: string;
  password: string;
  organizationId: string;
}

export interface GetUsersQuery {
  page: number;
  limit: number;
  search?: string;
  role?: UserRole;
  organizationId?: string;
}

export interface UpdateUserInput {
  name?: string;
  phone?: string;
  email?: string;
  organizationId?: string | null;
}

export interface CreateEventManagerInput {
  name: string;
  email: string;
  phone?: string;
  password: string;
  organizationId?: string;
}

export interface CreateSupportAgentInput {
  name: string;
  email: string;
  phone?: string;
  password: string;
  organizationId: string;
}

export interface UpdateEventManagerInput {
  name?: string;
  email?: string;
  phone?: string;
}

export interface UpdateUserRoleInput {
  role: UserRole;
}

export interface UpdateUserStatusInput {
  accountStatus?: AccountStatus;
  isEmailVerified?: boolean;
  reason?: string;
}
