require("dotenv").config();

function cleanUser(s) {
  return String(s || "")
    .trim()
    .replace(/^["']|["']$/g, "");
}

function cleanPass(s) {
  return String(s || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/\s+/g, "");
}

const user = cleanUser(process.env.EMAIL_USER);
const pass = cleanPass(process.env.EMAIL_PASSWORD);
const host = cleanUser(process.env.EMAIL_HOST);
const from = cleanUser(process.env.EMAIL_FROM);

console.log(
  JSON.stringify(
    {
      host,
      userPreview: user
        ? `${user.slice(0, 3)}…@${user.split("@")[1] || "?"}`
        : "(empty)",
      passLen: pass.length,
      passLooksLikeAppPassword: pass.length === 16 && /^[a-zA-Z0-9]+$/.test(pass),
      from: from || "(empty → uses EMAIL_USER)",
      fromIsPlaceholder: /your-email@/i.test(from),
      nextSteps: [
        "1) Turn on 2-Step Verification for EMAIL_USER",
        "2) Create App Password at https://myaccount.google.com/apppasswords",
        "3) Set EMAIL_PASSWORD to that 16-char value (no spaces)",
        "4) EMAIL_USER must be the same account the App Password was created for",
        "5) Workspace: admin must allow App Passwords, or use a personal Gmail SMTP for dev",
        "6) Restart backend after editing .env",
      ],
    },
    null,
    2,
  ),
);
