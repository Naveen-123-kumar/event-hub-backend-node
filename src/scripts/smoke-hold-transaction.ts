import { connectDatabase } from "../config/database";
import { Booking } from "../bookings/booking.model";

async function main() {
  await connectDatabase();
  const session = await Booking.startSession();
  try {
    session.startTransaction();
    const count = await Booking.countDocuments().session(session);
    await session.commitTransaction();
    console.log("Transaction smoke test OK. bookings visible in txn:", count);
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
    process.exit(0);
  }
}

main().catch((error) => {
  console.error("Transaction smoke test failed:", error);
  process.exit(1);
});
