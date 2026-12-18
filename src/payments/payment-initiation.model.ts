import { Table, Column, Model, DataType } from "sequelize-typescript";

export enum PaymentInitiationStatus {
  PROCESSING = "processing",
  READY = "ready",
  FAILED = "failed",
}

@Table({
  tableName: "payment_initiations",
  timestamps: true,
})
export class PaymentInitiation extends Model {
  @Column({
    type: DataType.UUID,
    defaultValue: DataType.UUIDV4,
    primaryKey: true,
  })
  declare id: string;

  @Column({ type: DataType.STRING(100), field: "booking_id", unique: true, allowNull: false })
  declare bookingId: string;

  @Column({ type: DataType.STRING(120), field: "idempotency_key", unique: true, allowNull: false })
  declare idempotencyKey: string;

  @Column({ type: DataType.STRING(100), field: "razorpay_order_id", unique: true, allowNull: true })
  declare razorpayOrderId: string | null;

  @Column({
    type: DataType.ENUM(...Object.values(PaymentInitiationStatus)),
    allowNull: false,
    defaultValue: PaymentInitiationStatus.PROCESSING,
  })
  declare status: PaymentInitiationStatus;

  @Column({ type: DataType.TEXT, field: "error_message", allowNull: true })
  declare errorMessage: string | null;
}
