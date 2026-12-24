import { describe, expect, it, vi } from "vitest";
import { ARCHITECTURE_FLOW, AWS_SERVICES } from "@/lib/projectInfo";
import { ARTICLE_URL, CRITERIA, QUICK_PATH, REQUIREMENTS, VIDEO_URL } from "@/lib/judges";
import { PAGE_HELP } from "@/lib/help";
import { buildCaseStudy, storyLines, WORKDAYS_PER_WEEK } from "@/lib/caseStudy";
import { scenario } from "@/lib/demoData";
import { runCooperativeMatch } from "@/lib/matcher";
import { buildStatusReport, overallState, parseStatusReport, type ServiceStatus, type StatusProbes } from "@/lib/status";

const probes = (over: Partial<StatusProbes> = {}): StatusProbes => ({
  now: () => 1_000, backendConfigured: () => true, probeDatabase: async () => ({ ok: true, status: "ok" }), storageConfigured: () => true,
  probeTranslate: async () => ({ ok: true }), aiConfigured: () => true, smsConfigured: () => false, mailConfigured: () => false, ...over,
});
const byId = (r: Awaited<ReturnType<typeof buildStatusReport>>, id: string) => r.services.find((s) => s.id === id)!;

describe("status report", () => {
  it("reports every service working when everything answers, and says how each was established", async () => {
    const report = await buildStatusReport(probes());
    expect(report.overall).toBe("operational");
    expect(report.services.map((s) => s.id)).toEqual(["database", "storage", "translation", "ai", "sms", "email", "nightly"]);
    expect(byId(report, "database")).toMatchObject({ state: "operational", check: "live" });
    expect(byId(report, "storage").check).toBe("config");
    expect(byId(report, "nightly").check).toBe("schedule");
    expect(report.checkedAt).toBe(new Date(1_000).toISOString());
  });

  it("reports text-message codes as switched off, or on, from configuration alone", async () => {
    const off = await buildStatusReport(probes());
    expect(byId(off, "sms")).toMatchObject({ state: "fallback", check: "config" });
    expect(byId(off, "sms").detail).toContain("unverified");
    expect(off.overall).toBe("operational");
    const on = await buildStatusReport(probes({ smsConfigured: () => true }));
    expect(byId(on, "sms").state).toBe("operational");
    expect(byId(off, "email")).toMatchObject({ state: "fallback", check: "config" });
    expect(byId(off, "email").detail).toContain("not sent");
    expect(byId(await buildStatusReport(probes({ mailConfigured: () => true })), "email").state).toBe("operational");
  });

  it("times the live checks with the injected clock", async () => {
    let t = 0;
    const report = await buildStatusReport(probes({ now: () => (t += 40), probeDatabase: async () => ({ ok: true, status: "ok" }) }));
    expect(byId(report, "database").latencyMs).toBeGreaterThan(0);
  });

  it("treats a database that answers badly or not at all as down, and the whole app as down", async () => {
    const bad = await buildStatusReport(probes({ probeDatabase: async () => ({ ok: false, status: "HTTP 503" }) }));
    expect(byId(bad, "database")).toMatchObject({ state: "down" });
    expect(byId(bad, "database").detail).toContain("HTTP 503");
    expect(bad.overall).toBe("down");
    const dead = await buildStatusReport(probes({ probeDatabase: async () => { throw new Error("timeout"); } }));
    expect(byId(dead, "database")).toMatchObject({ state: "down", latencyMs: null });
    expect(dead.overall).toBe("down");
  });

  it("calls a Translate outage a fallback, not a failure, and keeps the app operational", async () => {
    const noCloud = await buildStatusReport(probes({ probeTranslate: async () => ({ ok: false }) }));
    expect(byId(noCloud, "translation")).toMatchObject({ state: "fallback" });
    expect(byId(noCloud, "translation").detail).not.toContain("(");
    expect(noCloud.overall).toBe("operational");
    const threw = await buildStatusReport(probes({ probeTranslate: async () => { throw new Error("denied"); } }));
    expect(byId(threw, "translation").state).toBe("fallback");
  });

  it("names the error class when Translate fails, but never echoes anything that is not a plain class name", async () => {
    const denied = await buildStatusReport(probes({ probeTranslate: async () => ({ ok: false, reason: "AccessDeniedException" }) }));
    expect(byId(denied, "translation").detail).toContain("(AccessDeniedException)");
    const unsafe = await buildStatusReport(probes({ probeTranslate: async () => ({ ok: false, reason: "User arn:aws:iam::1:role/x is not authorized" }) }));
    expect(byId(unsafe, "translation").detail).not.toContain("arn:aws");
    expect(byId(unsafe, "translation").detail).not.toContain("(");
  });

  it("handles a build with no backend, no bucket and no model without claiming anything works", async () => {
    const report = await buildStatusReport(probes({ backendConfigured: () => false, storageConfigured: () => false, aiConfigured: () => false }));
    expect(byId(report, "database")).toMatchObject({ state: "not_configured" });
    expect(byId(report, "storage")).toMatchObject({ state: "not_configured" });
    expect(byId(report, "ai")).toMatchObject({ state: "fallback" });
    expect(report.overall).toBe("operational");
  });

  it("ranks overall state by what the app cannot live without", () => {
    const s = (id: ServiceStatus["id"], state: ServiceStatus["state"]): ServiceStatus => ({ id, label: id, state, check: "live", detail: "", latencyMs: null });
    expect(overallState([s("database", "operational"), s("storage", "down")])).toBe("degraded");
    expect(overallState([s("database", "down"), s("storage", "operational")])).toBe("down");
    expect(overallState([s("database", "operational"), s("ai", "fallback")])).toBe("operational");
  });

  it("parses a report, drops malformed rows and refuses garbage", async () => {
    const good = await buildStatusReport(probes());
    expect(parseStatusReport(JSON.parse(JSON.stringify(good)))).toEqual(good);
    const mixed = parseStatusReport({ ...good, services: [...good.services, { id: "mystery", state: "operational" }, null] });
    expect(mixed.services).toHaveLength(good.services.length);
    expect(() => parseStatusReport(null)).toThrow();
    expect(() => parseStatusReport({ checkedAt: "x", services: [] })).toThrow();
  });
});

describe("status route", () => {
  it("serves the report with no-store, caches it briefly and rate limits a flood", async () => {
    vi.resetModules();
    vi.doMock("@/lib/backend", () => ({ backendConfigured: () => false }));
    vi.doMock("@/lib/s3", () => ({ s3Configured: () => false }));
    vi.doMock("@/lib/aiServer", () => ({ aiConfigured: () => false }));
    vi.doMock("@/lib/sms", () => ({ smsEnabled: () => false }));
    vi.doMock("@/lib/mail", () => ({ authMailEnabled: () => false }));
    const probe = vi.fn(async () => ({ ok: false, reason: "AccessDeniedException" }));
    vi.doMock("@/lib/translate", () => ({ probeTranslateService: probe }));
    const { GET } = await import("../app/api/status/route");
    const request = () => new Request("http://x/api/status", { headers: { "x-forwarded-for": "9.9.9.9" } });
    const first = await GET(request());
    expect(first.headers.get("cache-control")).toBe("no-store");
    const body = await first.json();
    const translation = body.services.find((s: { id: string }) => s.id === "translation");
    expect(translation.state).toBe("fallback");
    expect(translation.detail).toContain("AccessDeniedException");
    await GET(request());
    expect(probe).toHaveBeenCalledTimes(1);
    let limited = 0;
    for (let i = 0; i < 40; i++) if ((await GET(request())).status === 429) limited++;
    expect(limited).toBeGreaterThan(0);
    vi.doUnmock("@/lib/backend"); vi.doUnmock("@/lib/s3"); vi.doUnmock("@/lib/aiServer"); vi.doUnmock("@/lib/sms"); vi.doUnmock("@/lib/mail"); vi.doUnmock("@/lib/translate");
  });

  it("never exposes a secret, key or URL in the report", async () => {
    const text = JSON.stringify(await buildStatusReport(probes()));
    expect(text).not.toMatch(/https?:|apikey|eyJ|secret|arn:aws/i);
  });
});

describe("case study", () => {
  const result = runCooperativeMatch(scenario);

  it("reads the bakery's numbers from the engine's own loops", () => {
    const cs = buildCaseStudy(result, scenario, "hearth-sourdough")!;
    const sending = result.loops.filter((l) => l.senderId === "hearth-sourdough");
    const driving = result.loops.filter((l) => l.driverId === "hearth-sourdough");
    expect(cs.asSender.loops).toBe(sending.length);
    expect(cs.asDriver.loops).toBe(driving.length);
    expect(cs.asSender.savedUsd).toBeCloseTo(sending.reduce((n, l) => n + l.pricing.senderSaves, 0), 2);
    expect(cs.asDriver.earnedUsd).toBeCloseTo(driving.reduce((n, l) => n + l.pricing.driverEarns, 0), 2);
    expect(cs.asSender.courierUsd).toBeGreaterThan(cs.asSender.paidUsd);
    expect(cs.dayBenefitUsd).toBeCloseTo(cs.asSender.savedUsd + cs.asDriver.earnedUsd, 2);
    expect(cs.weekBenefitUsd).toBeCloseTo(cs.dayBenefitUsd * WORKDAYS_PER_WEEK, 1);
  });

  it("returns null for an unknown business and a sensible story for every real one", () => {
    expect(buildCaseStudy(result, scenario, "nobody")).toBeNull();
    for (const b of scenario.businesses) {
      const cs = buildCaseStudy(result, scenario, b.id)!;
      const lines = storyLines(cs);
      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(lines.join(" ")).toContain(b.name);
      expect(lines.join(" ")).not.toMatch(/NaN|undefined|\$-/);
    }
  });

  it("states the weekly figure is an assumption and never claims a measurement", () => {
    const text = storyLines(buildCaseStudy(result, scenario, "hearth-sourdough")!).join(" ");
    expect(text).toContain("assumption, not a measurement");
  });

  it("tells a story that matches a business with no loops at all", () => {
    const empty = { ...result, loops: [] };
    const cs = buildCaseStudy(empty, scenario, "hearth-sourdough")!;
    expect(cs.dayBenefitUsd).toBe(0);
    const text = storyLines(cs).join(" ");
    expect(text).toContain("stays empty");
    expect(text).not.toContain("assumption");
  });
});

describe("judge and project content", () => {
  const internal = new Set([...PAGE_HELP.map((p) => p.path), "/dashboard/simulator?run=1"]);
  const okHref = (href: string) => internal.has(href.split("?")[0]) || /^https:\/\/(github\.com\/Mahesh9teen\/BackhaulLoop|backhaulloop\.amplify\.app)/.test(href);

  it("links the tour, criteria and requirements only to real pages or this project's own URLs", () => {
    for (const s of QUICK_PATH) expect(okHref(s.href), s.href).toBe(true);
    for (const c of CRITERIA) for (const l of c.links) expect(okHref(l.href), l.href).toBe(true);
    for (const r of REQUIREMENTS) if (r.href) expect(okHref(r.href) || r.href === VIDEO_URL || r.href === ARTICLE_URL, r.href).toBe(true);
  });

  it("marks the video and article pending until they are linked, never done without a link", () => {
    for (const r of REQUIREMENTS) if (r.status === "done" && r.n >= 5 && r.n <= 6) expect(r.href).not.toBeNull();
    expect(REQUIREMENTS).toHaveLength(8);
    expect(REQUIREMENTS.map((r) => r.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(QUICK_PATH.reduce((n, s) => n + s.seconds, 0)).toBeLessThanOrEqual(150);
  });

  it("only says a service is live when the code and status check exist, and marks the undeployed one honestly", () => {
    expect(AWS_SERVICES.filter((s) => !s.live).map((s) => s.id)).toEqual(["ses", "sns"]);
    expect(new Set(AWS_SERVICES.map((s) => s.id)).size).toBe(AWS_SERVICES.length);
    expect(ARCHITECTURE_FLOW.length).toBeGreaterThan(0);
    for (const s of AWS_SERVICES) expect(s.cost.length).toBeGreaterThan(5);
  });
});
