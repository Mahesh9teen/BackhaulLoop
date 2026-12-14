import { translateHandlingNote } from "@/lib/translate";
import { parseTranslateBody } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body must be valid JSON" }, { status: 400 });
  }
  const parsed = parseTranslateBody(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

  const { text, source } = await translateHandlingNote(parsed.value.text, parsed.value.target);
  return Response.json({ text, source, target: parsed.value.target });
}
