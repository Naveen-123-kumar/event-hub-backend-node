import dotenv from "dotenv";

dotenv.config();

export const env = {
  port: Number(process.env.PORT) || 5000,

  mongoUri: process.env.MONGO_URI || "",

  jwtSecret: process.env.JWT_SECRET || "",

  // Gmail App Passwords are often pasted with spaces; strip them.
  emailHost: (process.env.EMAIL_HOST || "").trim().replace(/^["']|["']$/g, ""),
  emailPort: Number(process.env.EMAIL_PORT) || 587,
  emailUser: (process.env.EMAIL_USER || "").trim().replace(/^["']|["']$/g, ""),
  emailPassword: (process.env.EMAIL_PASSWORD || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/\s+/g, ""),
  emailFrom: (process.env.EMAIL_FROM || "").trim().replace(/^["']|["']$/g, ""),

  nodeEnv: process.env.NODE_ENV || "development",
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:3000",

  // Google
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
  googleCallbackUrl: (process.env.GOOGLE_CALLBACK_URL || "").replace(/^["']|["']$/g, ""),

  // LinkedIn
  linkedinClientId: process.env.LINKEDIN_CLIENT_ID || "",
  linkedinClientSecret: process.env.LINKEDIN_CLIENT_SECRET || "",
  linkedinCallbackUrl: (process.env.LINKEDIN_CALLBACK_URL || "").replace(/^["']|["']$/g, ""),

  awsRegion: process.env.AWS_REGION || "",
  awsS3Bucket: process.env.AWS_S3_BUCKET || "",
  awsAccessKeyId: process.env.AWS_ACCESS_KEY_ID || "",
  awsSecretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "",
};
