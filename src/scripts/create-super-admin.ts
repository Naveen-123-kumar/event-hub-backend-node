import bcrypt from "bcrypt";
import { connectDatabase } from "../config/database";
import { env } from "../config/env";
import { User } from "../modules/auth/auth.model";
import { UserRole } from "../modules/auth/auth.types";

const createSuperAdmin = async (): Promise<void> => {
  try {
    await connectDatabase();
    const email = process.env.SUPER_ADMIN_EMAIL?.toLowerCase().trim();
    const password = process.env.SUPER_ADMIN_PASSWORD;

    if (!email || !password) {
      throw new Error(
        "SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD are required",
      );
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const configuredSuperAdmin = await User.findOne({ email });

    if (configuredSuperAdmin) {
      configuredSuperAdmin.password = hashedPassword;
      configuredSuperAdmin.isEmailVerified = true;
      configuredSuperAdmin.authProvider = "local";
      configuredSuperAdmin.providerId = undefined;
      configuredSuperAdmin.role = UserRole.SUPER_ADMIN;
      configuredSuperAdmin.organizationId = null;
      await configuredSuperAdmin.save();
      console.log("Super Admin updated successfully.");
      process.exit(0);
    }

    const existingSuperAdmin = await User.findOne({
      role: UserRole.SUPER_ADMIN,
    });

    if (existingSuperAdmin) {
      existingSuperAdmin.email = email;
      existingSuperAdmin.password = hashedPassword;
      existingSuperAdmin.isEmailVerified = true;
      existingSuperAdmin.authProvider = "local";
      existingSuperAdmin.providerId = undefined;
      existingSuperAdmin.organizationId = null;
      await existingSuperAdmin.save();
      console.log("Super Admin updated successfully.");
      process.exit(0);
    }

    await User.create({
      email,
      password: hashedPassword,
      isEmailVerified: true,
      authProvider: "local",
      role: UserRole.SUPER_ADMIN,
      organizationId: null,
    });

    console.log("Super Admin created successfully.");

    process.exit(0);
  } catch (error) {
    console.error("Failed to create Super Admin:", error);

    process.exit(1);
  }
};

createSuperAdmin();
