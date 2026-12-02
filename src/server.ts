import app from "./app";
import { expireStaleBookings } from "./bookings/booking.service";
import { env } from "./config/env";
import { connectDatabase } from "./config/database";
import { connectMySQL } from "./config/mysql";

const startServer = async (): Promise<void> => {
  await connectDatabase();
  await connectMySQL();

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
  }, 60_000);
};

startServer();
