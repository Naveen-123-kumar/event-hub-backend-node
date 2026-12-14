import mongoose from "mongoose";
import { env } from "./env";
import { ensureUserIndexes } from "../modules/auth/auth.model";

function isReplicaSetUri(uri: string) {
  return /[?&]replicaSet=/i.test(uri) || /mongodb\+srv:\/\//i.test(uri);
}

async function assertTransactionsSupported() {
  const admin = mongoose.connection.db?.admin();
  if (!admin) return;
  try {
    const hello = await admin.command({ hello: 1 });
    const setName = hello.setName as string | undefined;
    if (!setName) {
      throw new Error(
        "MongoDB is running as a standalone node. Multi-document transactions (ticket holds) require a replica set. " +
          "Start the local replica set with `powershell -File .\\scripts\\start-mongo-replica.ps1` " +
          "or convert the Windows service with an elevated `scripts\\convert-windows-mongo-to-replica.ps1`, " +
          "then set MONGO_URI with `?replicaSet=rs0`.",
      );
    }
    console.log(`MongoDB replica set ready: ${setName}`);
  } catch (error) {
    if (error instanceof Error && error.message.includes("replica set")) throw error;
    // Atlas / restricted users may not allow hello introspection; connection still proceeds.
    console.warn("Could not verify MongoDB replica set status:", error);
  }
}

export const connectDatabase = async (): Promise<void> => {
  try {
    if (!env.mongoUri) {
      throw new Error("MONGO_URI is required");
    }

    if (env.nodeEnv !== "production" && !isReplicaSetUri(env.mongoUri) && !env.mongoUri.includes("mongodb+srv://")) {
      console.warn(
        "MONGO_URI does not include replicaSet=… — ticket holds use transactions and will fail on a standalone mongod.",
      );
    }

    await mongoose.connect(env.mongoUri, {
      // Keep server selection responsive so misconfigured replica sets fail clearly.
      serverSelectionTimeoutMS: 10_000,
    });
    await assertTransactionsSupported();
    await ensureUserIndexes();

    console.log("MongoDB connected successfully");
  } catch (error) {
    console.error("MongoDB connection failed:", error);
    process.exit(1);
  }
};
