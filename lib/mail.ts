import { SendEmailCommand, SESv2Client } from "@aws-sdk/client-sesv2";
import type { AccountEmail } from "./authMail";

/** Account emails are off until a verified SES sender is configured, because the AWS account must first own and verify that address. */
export const authMailFrom = () => (process.env.AUTH_MAIL_FROM ?? "").trim();
export const authMailEnabled = () => authMailFrom().length > 0;

let client: SESv2Client | undefined;
export const sesClient = () => (client ??= new SESv2Client({ region: process.env.AUTH_MAIL_REGION || process.env.AWS_REGION || "us-east-1" }));

/** Sends one email. The address and body are never logged. */
export async function sendAccountMail(to: string, email: AccountEmail): Promise<void> {
  await sesClient().send(new SendEmailCommand({
    FromEmailAddress: authMailFrom(),
    Destination: { ToAddresses: [to] },
    Content: { Simple: {
      Subject: { Data: email.subject, Charset: "UTF-8" },
      Body: { Html: { Data: email.html, Charset: "UTF-8" }, Text: { Data: email.text, Charset: "UTF-8" } },
    } },
  }));
}
