import { apiV1Response } from "@/lib/apiV1Server";

export const dynamic = "force-dynamic";

/** GET /api/v1/loops?status=&limit=&before= : your loops, newest first. */
export const GET = (request: Request) => apiV1Response(request, { kind: "loops" });
