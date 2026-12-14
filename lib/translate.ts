import { TranslateClient, TranslateTextCommand } from "@aws-sdk/client-translate";
import { fallbackTranslate, type LangCode } from "./translateCore";

export interface TranslateResult {
  text: string;
  source: "amazon-translate" | "fallback";
}

let client: TranslateClient | undefined;

/**
 * Amazon Translate with a graceful offline fallback, so throttling, missing permissions or a
 * cold start never breaks the driver card.
 */
export async function translateHandlingNote(text: string, target: LangCode): Promise<TranslateResult> {
  if (target === "en") return { text, source: "fallback" };
  try {
    client ??= new TranslateClient({ region: process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION ?? "us-east-1" });
    const out = await client.send(
      new TranslateTextCommand({ Text: text, SourceLanguageCode: "en", TargetLanguageCode: target }),
    );
    if (out.TranslatedText) return { text: out.TranslatedText, source: "amazon-translate" };
  } catch (err) {
    console.warn("Amazon Translate unavailable, using fallback:", (err as Error).name);
  }
  return { text: fallbackTranslate(text, target), source: "fallback" };
}
