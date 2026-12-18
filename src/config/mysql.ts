import { Sequelize } from "sequelize-typescript";
import dotenv from "dotenv";
import { Payment } from "../payments/payment.model";
import { PaymentWebhookEvent } from "../payments/payment-webhook.model";
import { PaymentInitiation } from "../payments/payment-initiation.model";
dotenv.config();

const sequelize = new Sequelize({
  dialect: "mysql",

  host: process.env.MYSQL_HOST,
  port: Number(process.env.MYSQL_PORT || 3306),
  username: process.env.MYSQL_USER,
  password: process.env.MYSQL_PASSWORD,
  database: process.env.MYSQL_DATABASE,

  models: [Payment, PaymentWebhookEvent, PaymentInitiation],

  logging: process.env.NODE_ENV === "development" ? console.log : false,

  pool: {
    max: 10,
    min: 0,
    acquire: 30000,
    idle: 10000,
  },

  define: {
    timestamps: true,
    underscored: true,
  },
});

export const connectMySQL = async (): Promise<void> => {
  try {
    await sequelize.authenticate();
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS payments (
        id CHAR(36) NOT NULL PRIMARY KEY,
        booking_id VARCHAR(100) NOT NULL,
        idempotency_key VARCHAR(120) NULL,
        razorpay_order_id VARCHAR(100) NOT NULL,
        razorpay_payment_id VARCHAR(100) NULL,
        amount BIGINT NOT NULL,
        currency VARCHAR(3) NOT NULL DEFAULT 'INR',
        status ENUM('created', 'pending', 'success', 'failed', 'cancelled', 'refunded') NOT NULL DEFAULT 'created',
        payment_method ENUM('card', 'upi', 'netbanking', 'wallet', 'other') NULL,
        failure_reason TEXT NULL,
        gateway_response JSON NULL,
        paid_at DATETIME NULL,
        refunded_at DATETIME NULL,
        created_at DATETIME NOT NULL,
        updated_at DATETIME NOT NULL,
        UNIQUE KEY payments_razorpay_order_id (razorpay_order_id),
        UNIQUE KEY payments_razorpay_payment_id (razorpay_payment_id),
        KEY payments_booking_id (booking_id)
        ,UNIQUE KEY payments_booking_id_unique (booking_id)
        ,UNIQUE KEY payments_idempotency_key_unique (idempotency_key)
      )
    `);
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS payment_webhook_events (
        id CHAR(36) NOT NULL PRIMARY KEY,
        event_id VARCHAR(150) NOT NULL,
        event_type VARCHAR(100) NOT NULL,
        status ENUM('processing', 'processed', 'failed') NOT NULL DEFAULT 'processing',
        payload JSON NULL,
        error_message TEXT NULL,
        attempts INT NOT NULL DEFAULT 0,
        processed_at DATETIME NULL,
        created_at DATETIME NOT NULL,
        updated_at DATETIME NOT NULL,
        UNIQUE KEY payment_webhook_events_event_id (event_id)
      )
    `);
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS payment_initiations (
        id CHAR(36) NOT NULL PRIMARY KEY,
        booking_id VARCHAR(100) NOT NULL,
        idempotency_key VARCHAR(120) NOT NULL,
        razorpay_order_id VARCHAR(100) NULL,
        status ENUM('processing', 'ready', 'failed') NOT NULL DEFAULT 'processing',
        error_message TEXT NULL,
        created_at DATETIME NOT NULL,
        updated_at DATETIME NOT NULL,
        UNIQUE KEY payment_initiations_booking_id (booking_id),
        UNIQUE KEY payment_initiations_idempotency_key (idempotency_key),
        UNIQUE KEY payment_initiations_razorpay_order_id (razorpay_order_id)
      )
    `);

    const [paymentColumns] = await sequelize.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payments'`,
    );
    const paymentColumnNames = new Set(
      (paymentColumns as Array<{ COLUMN_NAME: string }>).map((row) => row.COLUMN_NAME),
    );
    if (!paymentColumnNames.has("idempotency_key")) {
      await sequelize.query(
        `ALTER TABLE payments ADD COLUMN idempotency_key VARCHAR(120) NULL`,
      );
    }

    const [paymentIndexes] = await sequelize.query(
      `SELECT INDEX_NAME FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payments'`,
    );
    const paymentIndexNames = new Set(
      (paymentIndexes as Array<{ INDEX_NAME: string }>).map((row) => row.INDEX_NAME),
    );
    if (!paymentIndexNames.has("payments_booking_id_unique")) {
      await sequelize.query(
        `ALTER TABLE payments ADD UNIQUE INDEX payments_booking_id_unique (booking_id)`,
      );
    }
    if (!paymentIndexNames.has("payments_idempotency_key_unique")) {
      await sequelize.query(
        `ALTER TABLE payments ADD UNIQUE INDEX payments_idempotency_key_unique (idempotency_key)`,
      );
    }
    console.log("MySQL connected; payment tables are ready");
  } catch (error) {
    console.error("MySQL connection failed:", error);
    throw error;
  }
};

export default sequelize;
