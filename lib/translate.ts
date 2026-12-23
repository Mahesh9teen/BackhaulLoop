import { TranslateClient, TranslateTextCommand } from "@aws-sdk/client-translate";
import { fallbackTranslate, type LangCode } from "./translateCore";

export interface TranslateResult {
  text: string;
  source: "amazon-translate" | "fallback";
}

let client: TranslateClient | undefined;

/**
 * Amazon Translate with a graceful offline fallback, so throttling, missing permissions or a
 * cold start never breaks the driver card. Text only leaves the app for Amazon Translate when
 * `allowCloud` is set (signed-in callers); anonymous callers get the offline phrasebook.
 */
export async function translateHandlingNote(text: string, target: LangCode, allowCloud = false): Promise<TranslateResult> {
  if (target === "en") return { text, source: "fallback" };
  if (!allowCloud) return { text: fallbackTranslate(text, target), source: "fallback" };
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

/** A two-character real request used only by the status page. Returns the error class name (never its message) when it fails. */
export async function probeTranslateService(): Promise<{ ok: boolean; reason?: string }> {
  try {
    client ??= new TranslateClient({ region: process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION ?? "us-east-1" });
    const out = await client.send(new TranslateTextCommand({ Text: "ok", SourceLanguageCode: "en", TargetLanguageCode: "es" }));
    return out.TranslatedText ? { ok: true } : { ok: false, reason: "EmptyResponse" };
  } catch (err) {
    return { ok: false, reason: (err as Error).name };
  }
}
