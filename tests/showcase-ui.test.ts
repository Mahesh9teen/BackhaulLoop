// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CaseStudyPage } from "@/components/dashboard/CaseStudyPage";
import { JudgesPage } from "@/components/dashboard/JudgesPage";
import { ARTICLE_URL, VIDEO_URL } from "@/lib/judges";
import { ReliabilityPage } from "@/components/dashboard/ReliabilityPage";
import { UnderTheHoodPage } from "@/components/dashboard/UnderTheHoodPage";

let root: Root, container: HTMLDivElement;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const render = async (node: Parameters<Root["render"]>[0]) => { await act(async () => root.render(node)); for (let i = 0; i < 4; i++) await flush(); };

const service = (id: string, label: string, state: string, check = "live") => ({ id, label, state, check, detail: `${label} detail`, latencyMs: check === "live" ? 12 : null });
const report = (overrides: Record<string, string> = {}) => ({
  checkedAt: "2026-12-23T08:00:00.000Z",
  services: [
    service("database", "Database and sign-in (Amplify backend)", overrides.database ?? "operational"),
    service("storage", "Photo storage (Amazon S3)", overrides.storage ?? "operational", "config"),
    service("translation", "Handling-note translation (Amazon Translate)", overrides.translation ?? "operational"),
    service("ai", "Cargo and photo advice (Amazon Bedrock)", overrides.ai ?? "fallback", "config"),
    service("nightly", "Overnight re-match and rollups (AWS Lambda)", "operational", "schedule"),
  ],
});
const answer = (body: unknown, ok = true, status = 200) => vi.fn(async () => ({ ok, status, json: async () => body }));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe("Reliability page", () => {
  it("shows each service, how it was checked, and the overall state", async () => {
    vi.stubGlobal("fetch", answer(report()));
    await render(createElement(ReliabilityPage));
    const text = container.textContent ?? "";
    expect(text).toContain("All systems working");
    expect(text).toContain("Checked just now · 12 ms");
    expect(text).toContain("Configuration check only");
    expect(text).toContain("Scheduled; run history not visible here");
    expect(container.querySelector('[data-service="ai"]')!.getAttribute("data-state")).toBe("fallback");
    expect(text).toContain("Using fallback");
  });

  it("shows a down database plainly and never the all-clear", async () => {
    vi.stubGlobal("fetch", answer(report({ database: "down" })));
    await render(createElement(ReliabilityPage));
    expect(container.textContent).toContain("The backend is down; only the simulator is available");
    expect(container.textContent).not.toContain("All systems working");
  });

  it("reports unknown, not healthy, when the status cannot be fetched", async () => {
    vi.stubGlobal("fetch", answer({}, false, 500));
    await render(createElement(ReliabilityPage));
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("Status unknown");
    expect(container.textContent).not.toContain("All systems working");
    expect(container.querySelector('[data-testid="status-panel"] ul')!.children).toHaveLength(0);
  });

  it("explains a rate limit and can re-check on demand", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({}) })
      .mockResolvedValue({ ok: true, status: 200, json: async () => report() });
    vi.stubGlobal("fetch", fetchMock);
    await render(createElement(ReliabilityPage));
    expect(container.textContent).toContain("Too many checks");
    const again = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Check again"))!;
    await act(async () => again.click());
    for (let i = 0; i < 4; i++) await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("All systems working");
  });

  it("rejects a malformed response instead of rendering it", async () => {
    vi.stubGlobal("fetch", answer({ checkedAt: "x", services: [{ id: "nope" }] }));
    await render(createElement(ReliabilityPage));
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });
});

describe("Under the hood page", () => {
  it("lists every AWS service with live status where a check exists, and marks the undeployed one", async () => {
    vi.stubGlobal("fetch", answer(report({ translation: "fallback" })));
    await render(createElement(UnderTheHoodPage));
    const rows = [...container.querySelectorAll("tbody tr")];
    expect(rows.length).toBeGreaterThanOrEqual(7);
    const row = (name: string) => rows.find((r) => r.textContent?.includes(name))!.textContent ?? "";
    expect(row("Amazon Translate")).toContain("Using fallback");
    expect(row("AWS Amplify")).toContain("Working");
    expect(row("Amazon SES")).toContain("Built, not deployed");
    expect(row("CloudWatch")).toContain("In use");
    expect(container.querySelector('svg[role="img"]')!.getAttribute("aria-label")).toContain("Architecture");
    expect(container.textContent).toContain("not an invoice");
  });

  it("still renders the table when status cannot be fetched", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await render(createElement(UnderTheHoodPage));
    expect(container.querySelectorAll("tbody tr").length).toBeGreaterThanOrEqual(7);
    expect(container.textContent).not.toContain("Working");
  });
});

describe("For judges page", () => {
  it("shows the tour, the criteria and a requirements table where items without a published link are Pending", async () => {
    await render(createElement(JudgesPage));
    const text = container.textContent ?? "";
    expect(text).toContain("Two-minute tour");
    expect(container.querySelectorAll("section")[0].querySelectorAll("li")).toHaveLength(6);
    expect(text).toContain("Technical innovation and originality");
    const requirements = [...container.querySelectorAll("tbody tr")];
    expect(requirements).toHaveLength(8);
    expect(requirements.find((r) => r.textContent?.includes("Demo video"))!.textContent).toContain(VIDEO_URL ? "Done" : "Pending");
    expect(requirements.find((r) => r.textContent?.includes("Article of"))!.textContent).toContain(ARTICLE_URL ? "Done" : "Pending");
    expect(requirements.find((r) => r.textContent?.includes("Live public URL"))!.textContent).toContain("Done");
    for (const a of container.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')) expect(a.rel).toContain("noopener");
  });
});

describe("Case study page", () => {
  it("computes the bakery's before and after from the engine and switches business", async () => {
    await render(createElement(CaseStudyPage));
    expect(container.textContent).toContain("Illustrative scenario");
    expect(container.querySelector('[data-testid="before"]')!.textContent).toContain("driven empty");
    expect(container.querySelector('[data-testid="before"]')!.textContent).toContain("$20.55");
    expect(container.querySelector('[data-testid="after"]')!.textContent).toContain("$11.97");
    expect(container.querySelector('[data-testid="after"]')!.textContent).toContain("saving $8.58");
    expect(container.textContent).toContain("assumption, not a measurement");
    expect(container.textContent).toContain("What this does not prove");

    const select = container.querySelector<HTMLSelectElement>("#cs-business")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "roast-lab");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.textContent).toContain("Roast Lab Coffee");
    expect(container.querySelector('[data-testid="after"]')!.textContent).not.toContain("$11.97");
  });
});
