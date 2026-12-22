import app from "./app";
import { expireStaleBookings } from "./bookings/booking.service";
import { env } from "./config/env";
import { connectDatabase } from "./config/database";
import { connectMySQL } from "./config/mysql";
import { verifySmtpConnection } from "./modules/services/email.service";
import { reconcilePendingPayments } from "./payments/payment.controller";
import { startReportRunner } from "./reports/report-runner";
import { startEventLoopMonitor } from "./observability/event-loop-monitor";
import mongoose from "mongoose";
import sequelize from "./config/mysql";

const startServer = async (): Promise<void> => {
  await connectDatabase();
  await connectMySQL();
  await verifySmtpConnection();
  const stopReportRunner = await startReportRunner();
  const stopEventLoopMonitor = startEventLoopMonitor();

  app.get("/", (req, res) => {
    res.send("EventHub Node Backend is running...");
  });

  const server = app.listen(env.port, () => {
    console.log(`Server running on port ${env.port}`);
  });

  const maintenanceTimer = setInterval(() => {
    expireStaleBookings().catch((error) => {
      console.error("Failed to expire ticket holds", error);
    });
    reconcilePendingPayments().catch((error) => {
      console.error("Failed to reconcile payments", error);
    });
  }, 60_000);

  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    clearInterval(maintenanceTimer);
    stopEventLoopMonitor();
    void (async () => {
      try {
        await Promise.all([
          new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
          stopReportRunner(),
        ]);
      } catch (error) {
        console.error("Could not stop server or report workers", error);
        process.exitCode = 1;
      } finally {
        const results = await Promise.allSettled([mongoose.disconnect(), sequelize.close()]);
        for (const result of results) {
          if (result.status === "rejected") {
            console.error("Could not close database connection", result.reason);
            process.exitCode = 1;
          }
        }
      }
    })();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
};

startServer();
