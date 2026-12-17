import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";

/** The model is opt-in: with no AI_MODEL_ID the cargo copilot uses its offline rules and photo checks report "not enabled". */
export const aiModelId = () => process.env.AI_MODEL_ID?.trim() ?? "";
export const aiConfigured = () => aiModelId() !== "" && process.env.AI_ENABLED !== "false";

export class AiUnavailableError extends Error {}

let client: BedrockRuntimeClient | undefined;

export interface ModelRequest {
  system: string;
  text: string;
  image?: { bytes: Uint8Array; format: "jpeg" | "png" | "webp" };
}

/**
 * One deterministic Amazon Bedrock call. Data stays inside the AWS account: no third-party AI service is contacted.
 * Returns the model's text reply; callers must treat it as untrusted and validate it.
 */
export async function askModel({ system, text, image }: ModelRequest, timeoutMs = 25_000): Promise<string> {
  if (!aiConfigured()) throw new AiUnavailableError("AI is not enabled for this deployment.");
  client ??= new BedrockRuntimeClient({ region: process.env.AI_REGION || process.env.AWS_REGION || "us-east-1" });
  const response = await client.send(
    new ConverseCommand({
      modelId: aiModelId(),
      system: [{ text: system }],
      messages: [{ role: "user", content: [...(image ? [{ image: { format: image.format, source: { bytes: image.bytes } } }] : []), { text }] }],
      inferenceConfig: { maxTokens: 700, temperature: 0 },
    }),
    { abortSignal: AbortSignal.timeout(timeoutMs) },
  );
  const reply = response.output?.message?.content?.map((part) => ("text" in part && typeof part.text === "string" ? part.text : "")).join("") ?? "";
  if (!reply.trim()) throw new Error("The model returned no text.");
  return reply;
}

/** Test hook: forget the cached client so a test can swap the mocked SDK. */
export const resetAiClient = () => { client = undefined; };
