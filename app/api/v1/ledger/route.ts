import { apiV1Response } from "@/lib/apiV1Server";

export const dynamic = "force-dynamic";

/** GET /api/v1/ledger : your monthly savings and earnings. */
export const GET = (request: Request) => apiV1Response(request, { kind: "ledger" });
