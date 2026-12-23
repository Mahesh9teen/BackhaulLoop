import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";

/** SMS is off unless it is switched on explicitly, because the AWS account must first be enabled for SMS and the app role allowed to publish. */
export const smsEnabled = () => process.env.SMS_ENABLED === "true";

let client: SNSClient | undefined;

export const smsClient = () => (client ??= new SNSClient({ region: process.env.SMS_REGION || process.env.AWS_REGION || "us-east-1" }));

/** Sends one transactional text. The number and message are never logged. */
export async function sendSms(phoneE164: string, message: string): Promise<void> {
  await smsClient().send(new PublishCommand({
    PhoneNumber: phoneE164, Message: message,
    MessageAttributes: { "AWS.SNS.SMS.SMSType": { DataType: "String", StringValue: "Transactional" } },
  }));
}
