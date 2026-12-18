import app from "./app";
import { expireStaleBookings } from "./bookings/booking.service";
import { env } from "./config/env";
import { connectDatabase } from "./config/database";
import { connectMySQL } from "./config/mysql";
import { verifySmtpConnection } from "./modules/services/email.service";
import { reconcilePendingPayments } from "./payments/payment.controller";

const startServer = async (): Promise<void> => {
  await connectDatabase();
  await connectMySQL();
  await verifySmtpConnection();

  app.get("/", (req, res) => {
    res.send("EventHub Node Backend is running...");
  });

  app.listen(env.port, () => {
    console.log(`Server running on port ${env.port}`);
  });

  setInterval(() => {
    expireStaleBookings().catch((error) => {
      console.error("Failed to expire ticket holds", error);
    });
    reconcilePendingPayments().catch((error) => {
      console.error("Failed to reconcile payments", error);
    });
  }, 60_000);
};

startServer();
