import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "../app/manifest";
import { feedbackUrl, FEEDBACK_MAX, isFeedbackKind } from "@/lib/feedback";
import { escapeXml, impactFileName, impactSvg, impactText, type Impact } from "@/lib/impact";
import { buildChecklist, checklistProgress, type ChecklistInput } from "@/lib/onboarding";
import { availableSteps, clampIndex, placeCard, TOUR_STEPS } from "@/lib/tour";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

const guest: ChecklistInput = { signedIn: false, hasProfile: false, simulatorRun: false, tripsPosted: 0, deliveriesPosted: 0, loopsClosed: 0 };

describe("getting-started checklist", () => {
  it("starts empty for a guest and ignores account data that cannot belong to them", () => {
    const items = buildChecklist({ ...guest, hasProfile: true, tripsPosted: 3, loopsClosed: 2 });
    expect(checklistProgress(items)).toMatchObject({ done: 0, total: 6, percent: 0, complete: false });
    expect(items.filter((i) => i.needsAccount).every((i) => !i.done)).toBe(true);
  });

  it("counts real progress and points at the next unfinished step", () => {
    const items = buildChecklist({ ...guest, simulatorRun: true, signedIn: true, hasProfile: true });
    const progress = checklistProgress(items);
    expect(progress).toMatchObject({ done: 3, percent: 50 });
    expect(progress.next?.id).toBe("trip");
  });

  it("completes only when every step is done", () => {
    const all = buildChecklist({ signedIn: true, hasProfile: true, simulatorRun: true, tripsPosted: 1, deliveriesPosted: 1, loopsClosed: 1 });
    expect(checklistProgress(all)).toMatchObject({ percent: 100, complete: true, next: null });
    expect(checklistProgress([])).toMatchObject({ percent: 0, complete: false });
  });
});

describe("product tour logic", () => {
  it("keeps only visible steps in their original order", () => {
    const visible = new Set(['[data-tour="help"]', '[data-tour="nav"]']);
    expect(availableSteps((s) => visible.has(s)).map((s) => s.id)).toEqual(["nav", "help"]);
    expect(availableSteps(() => false)).toEqual([]);
  });

  it("clamps the step index", () => {
    expect(clampIndex(-3, 5)).toBe(0);
    expect(clampIndex(9, 5)).toBe(4);
    expect(clampIndex(2, 0)).toBe(0);
  });

  it("places the card below when it fits, above when it does not, and never off-screen", () => {
    const viewport = { width: 1000, height: 700 };
    const card = { width: 300, height: 180 };
    expect(placeCard({ top: 100, left: 400, width: 100, height: 40 }, card, viewport).top).toBe(152);
    expect(placeCard({ top: 600, left: 400, width: 100, height: 40 }, card, viewport).top).toBe(408);
    const edge = placeCard({ top: 100, left: 0, width: 20, height: 20 }, card, viewport);
    expect(edge.left).toBe(12);
    const right = placeCard({ top: 100, left: 990, width: 10, height: 20 }, card, viewport);
    expect(right.left).toBe(688);
    const tiny = placeCard({ top: 100, left: 100, width: 50, height: 50 }, card, { width: 400, height: 200 });
    expect(tiny.top).toBeGreaterThanOrEqual(12);
    // a full-height sidebar gets the card beside it, not on top of it
    expect(placeCard({ top: 0, left: 0, width: 280, height: 700 }, card, viewport)).toEqual({ top: 24, left: 292 });
    // with no room on the right it falls back to the normal rules
    expect(placeCard({ top: 0, left: 0, width: 900, height: 700 }, card, viewport).left).toBeLessThanOrEqual(688);
  });

  it("targets elements that actually exist in the shell", () => {
    const sources = ["components/shell/AppShell.tsx", "components/motion/SearchButton.tsx", "components/shell/PageHelp.tsx", "components/Simulator.tsx"].map(read).join("\n");
    for (const step of TOUR_STEPS) {
      const attribute = step.selector.match(/data-tour="([^"]+)"/)![1];
      expect(sources, step.id).toContain(`data-tour="${attribute}"`);
    }
  });
});

describe("shareable impact card", () => {
  const impact: Impact = { title: "Hearth & <Home>", loops: 1, savedUsd: 12.345, emptyKm: 3.14159, co2Kg: 0.96, note: "Illustrative \"demo\" scenario" };

  it("summarises the totals with honest wording and correct pluralisation", () => {
    const text = impactText(impact);
    expect(text).toContain("1 pooled loop ·");
    expect(text).toContain("$12.35 saved");
    expect(text).toContain("3.1 empty km");
    expect(impactText({ ...impact, loops: 4, valueLabel: "saved & earned" })).toContain("4 pooled loops · $12.35 saved & earned");
  });

  it("escapes every user-supplied string so the image cannot inject markup", () => {
    expect(escapeXml(`<a href="x">&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;");
    const svg = impactSvg({ ...impact, title: "<script>alert(1)</script>" });
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg.startsWith("<svg")).toBe(true);
  });

  it("makes a safe file name", () => {
    expect(impactFileName(impact)).toBe("backhaulloop-hearth-home.png");
    expect(impactFileName({ ...impact, title: "///" })).toBe("backhaulloop-impact.png");
  });
});

describe("feedback link", () => {
  it("builds a prefilled GitHub issue that carries only the message and page path", () => {
    const url = new URL(feedbackUrl({ kind: "bug", message: "  Map won't load\nsecond line  ", path: "/dashboard/roi" })!);
    expect(url.origin + url.pathname).toBe("https://github.com/Mahesh9teen/BackhaulLoop/issues/new");
    expect(url.searchParams.get("title")).toBe("[bug] Map won't load");
    expect(url.searchParams.get("labels")).toBe("bug");
    expect(url.searchParams.get("body")).toBe("Map won't load\nsecond line\n\n---\nPage: /dashboard/roi");
  });

  it("refuses an empty message, caps the length and sanitises the path", () => {
    expect(feedbackUrl({ kind: "idea", message: "   ", path: "/" })).toBeNull();
    const long = new URL(feedbackUrl({ kind: "idea", message: "x".repeat(FEEDBACK_MAX + 500), path: "https://evil.example" })!);
    expect(long.searchParams.get("body")!.split("\n\n---")[0]).toHaveLength(FEEDBACK_MAX);
    expect(long.searchParams.get("body")).toContain("Page: /");
    expect(long.searchParams.get("labels")).toBe("enhancement");
  });

  it("validates the kind", () => {
    expect(isFeedbackKind("question")).toBe(true);
    expect(isFeedbackKind("spam")).toBe(false);
  });
});

describe("installable app", () => {
  it("declares an installable manifest whose icons exist on disk", () => {
    const m = manifest();
    expect(m).toMatchObject({ name: "BackhaulLoop", display: "standalone", start_url: "/dashboard" });
    const sizes = (m.icons ?? []).map((i) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect((m.icons ?? []).some((i) => i.purpose === "maskable")).toBe(true);
    for (const icon of m.icons ?? []) expect(existsSync(join(root, "public", icon.src)), icon.src).toBe(true);
    for (const shortcut of m.shortcuts ?? []) expect(shortcut.url.startsWith("/dashboard")).toBe(true);
  });

  it("ships an offline page and a service worker that only falls back for failed navigations", () => {
    expect(read("public/offline.html")).toContain("You're offline");
    const sw = read("public/sw.js");
    expect(sw).toContain('request.mode !== "navigate"');
    expect(sw).toContain("caches.match(OFFLINE_URL)");
    expect(sw).toContain('const TARGET = "/dashboard/loops"');
  });
});

describe("accessibility landmarks", () => {
  it("offers a skip link and a focusable main landmark on every page type", () => {
    expect(read("app/layout.tsx")).toContain('href="#main"');
    for (const file of ["app/page.tsx", "app/account/page.tsx", "app/not-found.tsx", "components/shell/AppShell.tsx", "components/track/SharedTrackingView.tsx"]) {
      const source = read(file);
      expect(source, file).toContain('id="main"');
      expect(source, file).toContain("tabIndex={-1}");
    }
  });

  it("respects reduced motion and forced colours", () => {
    expect(read("app/styles/base.css")).toContain("prefers-reduced-motion: reduce");
    expect(read("app/styles/components.css")).toContain("forced-colors: active");
  });
});
