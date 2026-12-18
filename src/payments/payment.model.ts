import { Table, Column, Model, DataType } from "sequelize-typescript";

export enum PaymentStatus {
  CREATED = "created",
  PENDING = "pending",
  SUCCESS = "success",
  FAILED = "failed",
  CANCELLED = "cancelled",
  REFUNDED = "refunded",
}

export enum PaymentMethod {
  CARD = "card",
  UPI = "upi",
  NETBANKING = "netbanking",
  WALLET = "wallet",
  OTHER = "other",
}

@Table({
  tableName: "payments",
  timestamps: true,
})
export class Payment extends Model {
  @Column({
    type: DataType.UUID,
    defaultValue: DataType.UUIDV4,
    primaryKey: true,
  })
  declare id: string;

  /**
   * Reference to the booking in MongoDB.
   * We don't create a MySQL foreign key because
   * the booking is stored in MongoDB.
   */
  @Column({
    type: DataType.STRING(100),
    field: "booking_id",
    allowNull: false,
    unique: true,
  })
  declare bookingId: string;

  @Column({
    type: DataType.STRING(120),
    field: "idempotency_key",
    unique: true,
    allowNull: true,
  })
  declare idempotencyKey: string | null;

  /**
   * Razorpay Order ID
   * Example: order_ABC123
   */
  @Column({
    type: DataType.STRING(100),
    field: "razorpay_order_id",
    unique: true,
    allowNull: false,
  })
  declare razorpayOrderId: string;

  /**
   * Razorpay Payment ID
   * Example: pay_ABC123
   */
  @Column({
    type: DataType.STRING(100),
    field: "razorpay_payment_id",
    allowNull: true,
  })
  declare razorpayPaymentId: string | null;

  /** Amount stored in rupees; Razorpay requests convert it to paise. */
  @Column({
    type: DataType.BIGINT,
    allowNull: false,
  })
  declare amount: number;

  @Column({
    type: DataType.STRING(3),
    field: "currency",
    allowNull: false,
    defaultValue: "INR",
  })
  declare currency: string;

  @Column({
    type: DataType.ENUM(...Object.values(PaymentStatus)),
    allowNull: false,
    defaultValue: PaymentStatus.CREATED,
  })
  declare status: PaymentStatus;

  @Column({
    type: DataType.ENUM(...Object.values(PaymentMethod)),
    field: "payment_method",
    allowNull: true,
  })
  declare paymentMethod: PaymentMethod | null;

  /**
   * Reason returned by payment gateway
   * when payment fails.
   */
  @Column({
    type: DataType.TEXT,
    field: "failure_reason",
    allowNull: true,
  })
  declare failureReason: string | null;

  /**
   * Store gateway response/reference if required
   * for auditing/debugging.
   */
  @Column({
    type: DataType.JSON,
    field: "gateway_response",
    allowNull: true,
  })
  declare gatewayResponse: Record<string, unknown> | null;

  /**
   * Timestamp when payment was successfully captured.
   */
  @Column({
    type: DataType.DATE,
    field: "paid_at",
    allowNull: true,
  })
  declare paidAt: Date | null;

  /**
   * Timestamp when payment was refunded.
   */
  @Column({
    type: DataType.DATE,
    field: "refunded_at",
    allowNull: true,
  })
  declare refundedAt: Date | null;
}
