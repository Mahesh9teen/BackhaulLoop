// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useDebouncedQuery } from "@/lib/useDebouncedQuery";

let root: Root, container: HTMLDivElement;
const run = vi.fn<(query: string | null) => Promise<string>>();
const seen: Array<{ data?: string; error?: string; pending: boolean }> = [];
function Probe({ query }: { query: string | null }) {
  const result = useDebouncedQuery(query, () => run(query), 500);
  seen.push(result);
  return createElement("span", null, `${result.pending ? "pending" : "idle"}:${result.data ?? result.error ?? ""}`);
}
const render = (query: string | null) => act(async () => root.render(createElement(Probe, { query })));

beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  run.mockReset().mockImplementation(async (q) => `result-${q}`);
  seen.length = 0;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it("waits for the key to settle and runs only the latest query", async () => {
  await render("a"); await render("b");
  await act(async () => vi.advanceTimersByTimeAsync(499));
  expect(run).not.toHaveBeenCalled();
  expect(container.textContent).toBe("pending:");
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(run).toHaveBeenCalledExactlyOnceWith("b");
  expect(container.textContent).toBe("idle:result-b");
});

it("never shows a result for inputs that have since changed, and does not run for a null key", async () => {
  await render("a"); await act(async () => vi.advanceTimersByTimeAsync(500));
  await render("c");
  expect(container.textContent).toBe("pending:");
  await render(null);
  expect(container.textContent).toBe("idle:");
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  expect(run).toHaveBeenCalledTimes(1);
});

it("reports failures against the key that failed", async () => {
  run.mockRejectedValue(new Error("preview exploded"));
  await render("a"); await act(async () => vi.advanceTimersByTimeAsync(500));
  expect(container.textContent).toBe("idle:preview exploded");
});
