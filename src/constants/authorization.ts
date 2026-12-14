import { UserRole, Permission } from "../modules/auth/auth.types";

/**
 * The only role map the API enforces. Middleware imports this file.
 */
export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  [UserRole.SUPER_ADMIN]: [
    Permission.ORGANIZATION_CREATE,
    Permission.ORGANIZATION_VIEW,
    Permission.ORGANIZATION_UPDATE,
    Permission.ORGANIZATION_DELETE,
    Permission.ORGANIZATION_LIFECYCLE_MANAGE,

    Permission.USER_CREATE,
    Permission.USER_VIEW,
    Permission.USER_UPDATE,
    Permission.USER_DELETE,
    Permission.USER_ASSIGN_ROLE,
    Permission.USER_MANAGE_STATUS,
    Permission.EVENT_MANAGER_MANAGE,
    Permission.ROLE_VIEW,

    Permission.EVENT_CREATE,
    Permission.EVENT_VIEW,
    Permission.EVENT_UPDATE,
    Permission.EVENT_DELETE,
    Permission.EVENT_PUBLISH,
    Permission.EVENT_MODERATE,

    Permission.TICKET_VIEW,

    Permission.REGISTRATION_VIEW,

    Permission.BOOKING_VIEW,
    Permission.BOOKING_MANAGE,
    Permission.BOOKING_VIEW_OWN,
    Permission.BOOKING_CREATE,
    Permission.BOOKING_CANCEL_OWN,

    Permission.PAYMENT_VIEW,
    Permission.PAYMENT_MANAGE,

    Permission.REPORT_PLATFORM_VIEW,
    Permission.REPORT_ORGANIZATION_VIEW,

    Permission.SUPPORT_VIEW,
    Permission.SUPPORT_MANAGE,
    Permission.SUPPORT_CREATE,
    Permission.AUDIT_VIEW,
    Permission.SETTINGS_VIEW,
    Permission.SETTINGS_MANAGE,
    Permission.NOTIFICATION_MANAGE,
  ],

  [UserRole.ORGANIZATION_ADMIN]: [
    Permission.ORGANIZATION_VIEW,
    Permission.ORGANIZATION_UPDATE,

    Permission.USER_CREATE,
    Permission.USER_VIEW,
    Permission.USER_UPDATE,
    Permission.USER_ASSIGN_ROLE,
    Permission.EVENT_MANAGER_MANAGE,

    Permission.EVENT_CREATE,
    Permission.EVENT_VIEW,
    Permission.EVENT_UPDATE,
    Permission.EVENT_DELETE,
    Permission.EVENT_PUBLISH,

    Permission.TICKET_CREATE,
    Permission.TICKET_VIEW,
    Permission.TICKET_UPDATE,
    Permission.TICKET_DELETE,

    Permission.REGISTRATION_VIEW,

    Permission.BOOKING_VIEW,
    Permission.BOOKING_VIEW_OWN,
    Permission.BOOKING_CREATE,
    Permission.BOOKING_CANCEL_OWN,

    Permission.REPORT_ORGANIZATION_VIEW,

    Permission.SUPPORT_VIEW,
    Permission.SUPPORT_MANAGE,
    Permission.SUPPORT_CREATE,
  ],

  [UserRole.EVENT_MANAGER]: [
    Permission.EVENT_CREATE,
    Permission.EVENT_VIEW,
    Permission.EVENT_UPDATE,
    Permission.EVENT_PUBLISH,

    Permission.TICKET_CREATE,
    Permission.TICKET_VIEW,
    Permission.TICKET_UPDATE,
    Permission.TICKET_DELETE,

    Permission.REGISTRATION_VIEW,
    Permission.SUPPORT_CREATE,
  ],

  [UserRole.CUSTOMER]: [
    Permission.EVENT_VIEW,
    Permission.EVENT_REPORT_CREATE,
    Permission.TICKET_VIEW,
    Permission.BOOKING_CREATE,
    Permission.BOOKING_VIEW_OWN,
    Permission.BOOKING_CANCEL_OWN,
    Permission.PAYMENT_CREATE,
    Permission.PAYMENT_VIEW_OWN,
    Permission.SUPPORT_CREATE,
    Permission.SUPPORT_VIEW,
  ],

  [UserRole.SUPPORT_AGENT]: [
    Permission.USER_VIEW,
    Permission.EVENT_VIEW,
    Permission.TICKET_VIEW,
    Permission.BOOKING_VIEW,
    Permission.REGISTRATION_VIEW,
    Permission.PAYMENT_VIEW,
    Permission.SUPPORT_VIEW,
    Permission.SUPPORT_MANAGE,
    Permission.SUPPORT_CREATE,
  ],
};
