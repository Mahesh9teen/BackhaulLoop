import { apiV1Response } from "@/lib/apiV1Server";

export const dynamic = "force-dynamic";

/** GET /api/v1/me : the business the key belongs to. */
export const GET = (request: Request) => apiV1Response(request, { kind: "me" });
