import axios from "axios";

import { env } from "../../config/env";

const LINKEDIN_AUTH_URL = "https://www.linkedin.com/oauth/v2/authorization";
const LINKEDIN_TOKEN_URL = "https://www.linkedin.com/oauth/v2/accessToken";
const LINKEDIN_USERINFO_URL = "https://api.linkedin.com/v2/userinfo";

export const getLinkedInAuthUrl = (state: string): string => {
  if (
    !env.linkedinClientId ||
    !env.linkedinClientSecret ||
    !env.linkedinCallbackUrl ||
    env.linkedinClientId.startsWith("your-")
  ) {
    throw new Error("LinkedIn OAuth is not configured");
  }
  const params = new URLSearchParams({
    response_type: "code",
    client_id: env.linkedinClientId,
    redirect_uri: env.linkedinCallbackUrl,
    scope: "openid profile email",
    state,
  });

  return `${LINKEDIN_AUTH_URL}?${params.toString()}`;
};

export const getLinkedInAccessToken = async (code: string): Promise<string> => {
  const params = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: env.linkedinClientId,
    client_secret: env.linkedinClientSecret,
    redirect_uri: env.linkedinCallbackUrl,
  });

  const response = await axios.post(LINKEDIN_TOKEN_URL, params.toString(), {
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
  });

  return response.data.access_token;
};

export interface LinkedInUserInfo {
  sub: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  picture?: string;
  email?: string;
  email_verified?: boolean;
}

export const getLinkedInUserInfo = async (
  accessToken: string,
): Promise<LinkedInUserInfo> => {
  const response = await axios.get<LinkedInUserInfo>(LINKEDIN_USERINFO_URL, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  return response.data;
};
