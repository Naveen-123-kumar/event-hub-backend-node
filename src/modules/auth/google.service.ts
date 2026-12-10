import { google } from "googleapis";
import { env } from "../../config/env";

export const googleOAuth2Client = new google.auth.OAuth2(
  env.googleClientId,
  env.googleClientSecret,
  env.googleCallbackUrl,
);

export const getGoogleAuthUrl = (
  state: string,
  nonce: string,
  codeChallenge: string,
): string => {
  if (!env.googleClientId || !env.googleClientSecret || !env.googleCallbackUrl) {
    throw new Error("Google OAuth is not configured");
  }
  const url = googleOAuth2Client.generateAuthUrl({
    access_type: "offline",
    scope: ["openid", "email", "profile"],
    prompt: "select_account",
    state,
    nonce,
  });
  const params = new URL(url);
  params.searchParams.set("code_challenge", codeChallenge);
  params.searchParams.set("code_challenge_method", "S256");
  return params.toString();
};
