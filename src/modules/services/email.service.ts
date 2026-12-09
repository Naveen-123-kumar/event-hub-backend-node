import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../../config/env";

function mailFrom() {
  const from = env.emailFrom.trim();
  if (!from || from.includes("your-email@")) return env.emailUser;
  return from;
}

function htmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function smtpAuthHint(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (!/Invalid login|BadCredentials|EAUTH|535/i.test(message)) {
    return message;
  }
  return [
    "Gmail rejected EMAIL_USER / EMAIL_PASSWORD (535 BadCredentials).",
    "Use a 16-character App Password for the SAME account as EMAIL_USER (not your normal Google password).",
    "Create one at https://myaccount.google.com/apppasswords (2-Step Verification must be ON).",
    "Google Workspace (@programming.com): an admin may need to allow App Passwords for your org.",
    "Put EMAIL_PASSWORD in .env with no spaces/quotes, then restart the backend.",
  ].join(" ");
}

function createTransporter(): Transporter {
  return nodemailer.createTransport({
    host: env.emailHost || "smtp.gmail.com",
    port: env.emailPort || 587,
    secure: (env.emailPort || 587) === 465,
    requireTLS: (env.emailPort || 587) !== 465,
    auth: {
      user: env.emailUser.trim(),
      pass: env.emailPassword.trim().replace(/\s/g, ""),
    },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  });
}

let transporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (!env.emailUser?.trim() || !env.emailPassword?.trim()) {
    throw new Error(
      "Email SMTP is not configured (EMAIL_USER / EMAIL_PASSWORD)",
    );
  }
  if (!transporter) {
    transporter = createTransporter();
  }
  return transporter;
}

/** Call on startup — logs success or the exact SMTP error. Does not crash the server. */
export async function verifySmtpConnection(): Promise<void> {
  if (!env.emailUser?.trim() || !env.emailPassword?.trim()) {
    console.error(
      "SMTP connection failed: EMAIL_USER / EMAIL_PASSWORD is not set in .env",
    );
    return;
  }

  try {
    await getTransporter().verify();
    console.log("SMTP connection successful");
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`SMTP connection failed: ${detail}`);
  }
}

async function deliverMail(options: {
  to: string;
  subject: string;
  html: string;
  text?: string;
}): Promise<void> {
  try {
    await getTransporter().sendMail({
      from: mailFrom(),
      to: options.to,
      subject: options.subject,
      html: options.html,
      text: options.text,
    });
  } catch (error) {
    throw new Error(smtpAuthHint(error));
  }
}

export const sendPasswordResetEmail = async (
  email: string,
  resetUrl: string,
): Promise<void> => {
  const safeResetUrl = htmlEscape(resetUrl);
  await deliverMail({
    to: email,
    subject: "Reset your EventHub password",
    text: `Reset your EventHub password: ${resetUrl}\n\nThis link expires in 15 minutes.`,

    html: `
      <div style="font-family: Arial, sans-serif;">
        
        <h2>Reset Your EventHub Password</h2>

        <p>
          We received a request to reset your EventHub password.
        </p>

        <p>
          Click the button below to set a new password:
        </p>

        <a
          href="${safeResetUrl}"
          style="
            display: inline-block;
            padding: 12px 20px;
            background-color: #000;
            color: #fff;
            text-decoration: none;
            border-radius: 5px;
          "
        >
          Set New Password
        </a>

        <p style="margin-top: 20px;">
          This link will expire in 15 minutes.
        </p>

        <p>
          If you did not request a password reset,
          you can safely ignore this email.
        </p>

      </div>
    `,
  });
};

export const sendEmailVerificationLink = async (
  email: string,
  verifyUrl: string,
): Promise<void> => {
  const safeVerifyUrl = htmlEscape(verifyUrl);
  await deliverMail({
    to: email,
    subject: "Verify your EventHub email",
    text: `Verify your EventHub email: ${verifyUrl}\n\nThis link expires in 24 hours.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2>Verify your EventHub email</h2>
        <p>Thanks for registering. Click the button below to verify this address.</p>
        <p>
          <a
            href="${safeVerifyUrl}"
            style="display:inline-block;padding:12px 20px;background-color:#000;color:#fff;text-decoration:none;border-radius:5px;"
          >
            Verify email
          </a>
        </p>
        <p>This link expires in 24 hours. If you did not create an EventHub account, ignore this email.</p>
      </div>
    `,
  });
};

/** Login / post-password OTP — email only (never SMS / mobile). */
export const sendLoginOtpEmail = async (email: string, otp: string): Promise<void> => {
  const safeOtp = htmlEscape(otp);
  await deliverMail({
    to: email,
    subject: "Your EventHub login verification code",
    text: `Your EventHub login verification code is ${otp}. It expires in 5 minutes.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2>Login verification — EventHub</h2>
        <p>Enter this 6-digit code to finish signing in. It expires in 5 minutes.</p>
        <p style="letter-spacing: 8px; font-size: 32px; font-weight: 700;">${safeOtp}</p>
        <p>If you did not ask for this code, you can ignore this email.</p>
      </div>
    `,
  });
};

export const sendVerificationOtpEmail = async (
  email: string,
  otp: string,
): Promise<void> => {
  const safeOtp = htmlEscape(otp);
  await deliverMail({
    to: email,
    subject: "Verify your EventHub email",
    text: `Verify your EventHub email with this code: ${otp}. It expires in 5 minutes.`,
    html: `
      <div
        style="
          font-family: Arial, sans-serif;
          max-width: 600px;
          margin: 0 auto;
          padding: 20px;
        "
      >
        <h2>Verify Your EventHub Email</h2>

        <p>
          Thank you for registering with EventHub.
          Please use the OTP below to verify your email address.
        </p>

        <div
          style="
            margin: 30px 0;
            padding: 20px;
            background-color: #f5f5f5;
            text-align: center;
            border-radius: 8px;
          "
        >
          <h1
            style="
              letter-spacing: 8px;
              margin: 0;
            "
          >
            ${safeOtp}
          </h1>
        </div>

        <p>
          This OTP will expire in <strong>5 minutes</strong>.
        </p>

        <p>
          If you did not create an EventHub account,
          you can safely ignore this email.
        </p>

        <p>
          Regards,<br />
          EventHub Team
        </p>
      </div>
    `,
  });
};
