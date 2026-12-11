export enum UserRole {
  SUPER_ADMIN = "super_admin",
  ORGANIZATION_ADMIN = "organization_admin",
  EVENT_MANAGER = "event_manager",
  CUSTOMER = "customer",
  SUPPORT_AGENT = "support_agent",
}

export enum AccountStatus {
  ACTIVE = "active",
  BLOCKED = "blocked",
}

export enum Permission {
  ORGANIZATION_CREATE = "organization:create",
  ORGANIZATION_VIEW = "organization:view",
  ORGANIZATION_UPDATE = "organization:update",
  ORGANIZATION_DELETE = "organization:delete",
  ORGANIZATION_LIFECYCLE_MANAGE = "organization:lifecycle_manage",

  USER_CREATE = "user:create",
  USER_VIEW = "user:view",
  USER_UPDATE = "user:update",
  USER_DELETE = "user:delete",
  USER_ASSIGN_ROLE = "user:assign_role",
  USER_MANAGE_STATUS = "user:manage_status",
  EVENT_MANAGER_MANAGE = "event_manager:manage",
  ROLE_VIEW = "role:view",

  EVENT_CREATE = "event:create",
  EVENT_VIEW = "event:view",
  EVENT_UPDATE = "event:update",
  EVENT_DELETE = "event:delete",
  EVENT_PUBLISH = "event:publish",
  EVENT_REPORT_CREATE = "event:report_create",
  EVENT_MODERATE = "event:moderate",

  TICKET_CREATE = "ticket:create",
  TICKET_VIEW = "ticket:view",
  TICKET_UPDATE = "ticket:update",
  TICKET_DELETE = "ticket:delete",

  REGISTRATION_VIEW = "registration:view",

  BOOKING_CREATE = "booking:create",
  BOOKING_VIEW_OWN = "booking:view_own",
  BOOKING_CANCEL_OWN = "booking:cancel_own",
  BOOKING_VIEW = "booking:view",
  BOOKING_MANAGE = "booking:manage",

  PAYMENT_CREATE = "payment:create",
  PAYMENT_VIEW_OWN = "payment:view_own",
  PAYMENT_VIEW = "payment:view",
  PAYMENT_MANAGE = "payment:manage",

  REPORT_PLATFORM_VIEW = "report:platform_view",
  REPORT_ORGANIZATION_VIEW = "report:organization_view",

  SUPPORT_VIEW = "support:view",
  SUPPORT_MANAGE = "support:manage",
  SUPPORT_CREATE = "support:create",

  AUDIT_VIEW = "audit:view",
  SETTINGS_VIEW = "settings:view",
  SETTINGS_MANAGE = "settings:manage",
  NOTIFICATION_MANAGE = "notification:manage",
}
