import mongoose from "mongoose";
import { env } from "./env";
import { ensureUserIndexes } from "../modules/auth/auth.model";

export const connectDatabase = async (): Promise<void> => {
  try {
    await mongoose.connect(env.mongoUri);
    await ensureUserIndexes();

    console.log("MongoDB connected successfully");
  } catch (error) {
    console.error("MongoDB connection failed:", error);

    process.exit(1);
  }
};
