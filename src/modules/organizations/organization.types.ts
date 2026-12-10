export enum OrganizationStatus {
  PENDING = "pending",
  ACTIVE = "active",
  INACTIVE = "inactive",
  REJECTED = "rejected",
  SUSPENDED = "suspended",
}

export interface CreateOrganizationInput {
  name: string;
  slug: string;
  description?: string;
  email?: string;
  phone?: string;
  logo?: string;
}

export interface UpdateOrganizationInput {
  name?: string;
  slug?: string;
  description?: string;
  email?: string;
  phone?: string;
  logo?: string;
  status?: OrganizationStatus;
  statusReason?: string;
}
