import { apiV1Response } from "@/lib/apiV1Server";

export const dynamic = "force-dynamic";

/** GET /api/v1/loops/{id} : one of your loops. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return apiV1Response(request, { kind: "loop", id });
}
