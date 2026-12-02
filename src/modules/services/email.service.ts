import nodemailer from "nodemailer";
import { env } from "../../config/env";

const transporter = nodemailer.createTransport({
  host: env.emailHost,
  port: env.emailPort,
  secure: false,

  auth: {
    user: env.emailUser,
    pass: env.emailPassword,
  },
});

async function deliverMail(options: {
  to: string;
  subject: string;
  html: string;
}): Promise<void> {
  if (!env.emailHost || !env.emailUser) {
    console.warn(
      `[email] SMTP is not configured. Would send "${options.subject}" to ${options.to}`,
    );
    return;
  }

  await transporter.sendMail({
    from: env.emailFrom || env.emailUser,
    to: options.to,
    subject: options.subject,
    html: options.html,
  });
}

export const sendPasswordResetEmail = async (
  email: string,
  resetUrl: string,
): Promise<void> => {
  await deliverMail({
    to: email,
    subject: "Reset your EventHub password",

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
          href="${resetUrl}"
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
  await deliverMail({
    to: email,
    subject: "Verify your EventHub email",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2>Verify your EventHub email</h2>
        <p>Thanks for registering. Click the button below to verify this address.</p>
        <p>
          <a
            href="${verifyUrl}"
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

export const sendLoginOtpEmail = async (email: string, otp: string): Promise<void> => {
  await deliverMail({
    to: email,
    subject: "Your EventHub sign-in code",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2>Sign in to EventHub</h2>
        <p>Use this code to sign in. It expires in 5 minutes.</p>
        <p style="letter-spacing: 8px; font-size: 32px; font-weight: 700;">${otp}</p>
        <p>If you did not ask for this code, you can ignore this email.</p>
      </div>
    `,
  });
};

export const sendVerificationOtpEmail = async (
  email: string,
  otp: string,
): Promise<void> => {
  await deliverMail({
    to: email,
    subject: "Verify your EventHub email",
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
            ${otp}
          </h1>
        </div>

        <p>
          This OTP will expire in <strong>10 minutes</strong>.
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
