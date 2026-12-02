import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { Booking } from "../../bookings/booking.model";
import { User } from "../../modules/auth/auth.model";
import { Event } from "../../modules/events/event.model";
import { Organization } from "../../modules/organizations/organization.model";
import { Ticket } from "../../tickets/ticket.model";

let replSet: MongoMemoryReplSet | null = null;

async function warmCollections() {
  const models = [Booking, User, Event, Organization, Ticket];
  for (const model of models) {
    await model.createCollection().catch(() => undefined);
    await model.syncIndexes();
  }
}

export async function connectTestMongo() {
  if (mongoose.connection.readyState !== 0) return;

  const external = process.env.MONGO_TEST_URI;
  if (external) {
    if (!external.includes("eventhub_test")) {
      throw new Error("MONGO_TEST_URI must point at a database named eventhub_test");
    }
    await mongoose.connect(external);
    await warmCollections();
    return;
  }

  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  await mongoose.connect(replSet.getUri("eventhub_test"));
  await warmCollections();
}

export async function clearTestMongo() {
  const db = mongoose.connection.db;
  if (!db) return;
  if (!db.databaseName.includes("eventhub_test")) {
    throw new Error(`Refusing to clear database ${db.databaseName}`);
  }
  const collections = await db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}

export async function disconnectTestMongo() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (replSet) {
    await replSet.stop();
    replSet = null;
  }
}
