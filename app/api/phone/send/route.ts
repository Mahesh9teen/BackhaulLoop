import { createClient } from "@aws-amplifygen3/backend-client-js";
import { randomInt } from "node:crypto";
import { backendAs, backendConfigured } from "@/lib/backend";
import { handlePhoneSend } from "@/lib/phoneSend";
import { clientKey, createRateLimiter } from "@/lib/rateLimit";
import { sendSms, smsClient, smsEnabled } from "@/lib/sms";

export const dynamic = "force-dynamic";

const allow = createRateLimiter(10, 60_000);

/** Texts a verification code to the signed-in caller's own saved number. See lib/phoneSend.ts for the rules. */
export async function POST(request: Request) {
  if (!backendConfigured()) return Response.json({ error: "backend_not_configured" }, { status: 503, headers: { "cache-control": "no-store" } });
  return handlePhoneSend(request, {
    smsEnabled, allow, clientKey, randomInt, send: sendSms,
    log: (message) => console.warn(message),
    target: (token) => Promise.resolve(backendAs(token).rpc("phone_otp_target", {})),
    issue: (userId, code) => {
      const service = createClient(process.env.AMPLIFY_BACKEND_URL!, { awsCredentialsProvider: () => smsClient().config.credentials() });
      return Promise.resolve(service.rpc("issue_phone_otp", { p_user_id: userId, p_code: code }));
    },
  });
}
