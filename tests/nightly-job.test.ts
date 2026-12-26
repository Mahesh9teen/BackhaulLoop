import { describe, expect, it, vi } from "vitest";
import { runNightlyJob, type RpcClient } from "../functions/nightly-rematch/index.mjs";

const rematchResult = { legs_closed: 2, requests_considered: 5, loops_proposed: 1, sender_saves_usd: 8.58 };
const rollupResult = { business_months: 2, network_months: 1 };
const recurringResult = { schedules: 3, created: 4 };

function fakeClient(impl: Record<string, () => { data: unknown; error: { code?: string; message: string } | null }>) {
  const withRecurring: Record<string, () => { data: unknown; error: { code?: string; message: string } | null }> = { run_recurring_schedules: () => ({ data: recurringResult, error: null }), ...impl };
  const rpc = vi.fn(async (name: string) => withRecurring[name]());
  return { client: { rpc } as unknown as RpcClient, rpc };
}

describe("nightly job", () => {
  it("posts recurring schedules first, then re-matches, then rebuilds the rollups, and returns every summary", async () => {
    const { client, rpc } = fakeClient({
      rematch_open_requests: () => ({ data: rematchResult, error: null }),
      refresh_ledger_rollups: () => ({ data: rollupResult, error: null }),
    });
    const log = vi.fn();

    const result = await runNightlyJob(client, log);

    expect(result).toEqual({ recurring: recurringResult, rematch: rematchResult, rollups: rollupResult });
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["run_recurring_schedules", "rematch_open_requests", "refresh_ledger_rollups"]);
    expect(rpc).toHaveBeenNthCalledWith(1, "run_recurring_schedules", { p_max: 500 });
    expect(rpc).toHaveBeenNthCalledWith(2, "rematch_open_requests", { p_max: 200 });
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ job: "nightly", rematch: rematchResult, failures: [] });
  });

  it("still rebuilds the rollups when the re-match fails, then fails the invocation", async () => {
    const { client, rpc } = fakeClient({
      rematch_open_requests: () => ({ data: null, error: { code: "42501", message: "permission denied" } }),
      refresh_ledger_rollups: () => ({ data: rollupResult, error: null }),
    });
    const log = vi.fn();

    await expect(runNightlyJob(client, log)).rejects.toThrow("rematch_open_requests failed: 42501: permission denied");

    expect(rpc).toHaveBeenCalledTimes(3);
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ rollups: rollupResult, failures: [expect.stringContaining("42501")] });
  });

  it("keeps matching and rebuilding rollups when the recurring job fails", async () => {
    const { client, rpc } = fakeClient({
      run_recurring_schedules: () => ({ data: null, error: { code: "42501", message: "denied" } }),
      rematch_open_requests: () => ({ data: rematchResult, error: null }),
      refresh_ledger_rollups: () => ({ data: rollupResult, error: null }),
    });
    await expect(runNightlyJob(client, vi.fn())).rejects.toThrow("run_recurring_schedules failed: 42501: denied");
    expect(rpc).toHaveBeenCalledTimes(3);
  });

  it("reports every failure when the jobs fail", async () => {
    const boom = { data: null, error: { message: "backend unreachable" } };
    const { client } = fakeClient({ rematch_open_requests: () => boom, refresh_ledger_rollups: () => boom });

    await expect(runNightlyJob(client, vi.fn())).rejects.toThrow(/rematch_open_requests failed: error: backend unreachable; refresh_ledger_rollups failed/);
  });
});
