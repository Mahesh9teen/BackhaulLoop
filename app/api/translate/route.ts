import { tokenIsValid } from "@/lib/backend";
import { clientKey, createRateLimiter } from "@/lib/rateLimit";
import { readJsonBody, RequestBodyTooLargeError } from "@/lib/requestBody";
import { translateHandlingNote } from "@/lib/translate";
import { bearerToken, parseTranslateBody } from "@/lib/validate";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4096;
const allow = createRateLimiter(30, 60_000);

export async function POST(request: Request) {
  if (!allow(clientKey(request.headers))) {
    return Response.json({ error: "Too many requests. Try again in a minute." }, { status: 429, headers: { "retry-after": "60" } });
  }
  let body: unknown;
  try {
    body = await readJsonBody(request, MAX_BODY_BYTES);
  } catch (err) {
    if (err instanceof RequestBodyTooLargeError) return Response.json({ error: "Body is too large" }, { status: 413 });
    return Response.json({ error: "Body must be valid JSON" }, { status: 400 });
  }
  const parsed = parseTranslateBody(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

  const token = bearerToken(request.headers.get("authorization"));
  const signedIn = token ? await tokenIsValid(token).catch(() => false) : false;
  const { text, source } = await translateHandlingNote(parsed.value.text, parsed.value.target, signedIn);
  return Response.json({ text, source, target: parsed.value.target });
}
