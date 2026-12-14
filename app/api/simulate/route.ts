import { scenario } from "@/lib/demoData";
import { runCooperativeMatch } from "@/lib/matcher";
import { zoneFor } from "@/lib/zones";

export const dynamic = "force-dynamic";

/** Zero-login simulator: runs the cooperative matcher over the pre-seeded neighbourhood. */
export async function GET() {
  try {
    const result = runCooperativeMatch(scenario);
    return Response.json({
      scenario,
      result,
      zones: Object.fromEntries(
        scenario.requests.map((r) => [r.id, { zoneFrom: zoneFor(r.pickup), zoneTo: zoneFor(r.dropoff) }]),
      ),
    });
  } catch (err) {
    console.error("simulate failed", err);
    return Response.json({ error: "The simulator hit an unexpected error. Please retry." }, { status: 500 });
  }
}
