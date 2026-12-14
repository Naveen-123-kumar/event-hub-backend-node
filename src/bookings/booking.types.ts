export enum BookingStatus {
  /** Legacy hold. New reservations use RESERVED. */
  PENDING = "PENDING",
  /** Inventory held, payment not started. */
  RESERVED = "RESERVED",
  /** Checkout started, waiting for a verified payment. */
  PAYMENT_PENDING = "PAYMENT_PENDING",
  CONFIRMED = "CONFIRMED",
  CANCELLED = "CANCELLED",
  FAILED = "FAILED",
  EXPIRED = "EXPIRED",
}

export const OPEN_HOLD_STATUSES = [
  BookingStatus.PENDING,
  BookingStatus.RESERVED,
  BookingStatus.PAYMENT_PENDING,
];

export enum PaymentStatus {
  PENDING = "PENDING",
  SUCCESS = "SUCCESS",
  FAILED = "FAILED",
  REFUNDED = "REFUNDED",
}

export interface BookingItem {
  ticketId: string;
  ticketName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface CreateBookingInput {
  eventId: string;

  items: {
    ticketId: string;
    quantity: number;
  }[];

  /** Optional promo code; discount is always calculated server-side. */
  couponCode?: string;
}
