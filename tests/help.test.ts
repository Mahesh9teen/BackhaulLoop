import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FAQ, GETTING_STARTED, GLOSSARY, GUIDELINES, isHelpShortcut, PAGE_HELP, pageHelpFor, searchHelp } from "@/lib/help";

describe("page help", () => {
  it("has a dedicated guide for every dashboard page, so new pages cannot ship without help", () => {
    const dir = join(process.cwd(), "app", "dashboard");
    const pages = readdirSync(dir).filter((name) => statSync(join(dir, name)).isDirectory());
    expect(pages.length).toBeGreaterThan(10);
    for (const page of pages) expect(pageHelpFor(`/dashboard/${page}`).path, page).toBe(`/dashboard/${page}`);
  });

  it("resolves the longest matching prefix, ignores a trailing slash and falls back to the overview", () => {
    expect(pageHelpFor("/dashboard").title).toBe("Overview");
    expect(pageHelpFor("/dashboard/").title).toBe("Overview");
    expect(pageHelpFor("/dashboard/loops/abc").title).toBe("My loops");
    expect(pageHelpFor("/dashboard/helpful").title).toBe("Overview");
    expect(pageHelpFor("/somewhere-else").title).toBe("Overview");
  });

  it("links every getting-started step to a real page", () => {
    const paths = new Set([...PAGE_HELP.map((p) => p.path), "/account"]);
    for (const g of GETTING_STARTED) for (const s of g.steps) expect(paths.has(s.href), s.href).toBe(true);
  });

  it("keeps ids and terms unique and every entry non-empty", () => {
    expect(new Set(FAQ.map((f) => f.id)).size).toBe(FAQ.length);
    expect(new Set(PAGE_HELP.map((p) => p.path)).size).toBe(PAGE_HELP.length);
    expect(new Set(GUIDELINES.map((g) => g.id)).size).toBe(GUIDELINES.length);
    for (const p of PAGE_HELP) expect(p.steps.length && p.tips.length && p.summary.length).toBeTruthy();
    for (const f of FAQ) expect(f.answer.length).toBeGreaterThan(20);
    for (const t of GLOSSARY) expect(t.meaning.length).toBeGreaterThan(10);
  });
});

describe("searchHelp", () => {
  it("returns nothing for a blank query", () => {
    expect(searchHelp("   ")).toEqual([]);
  });

  it("requires every word to match and ranks title matches first", () => {
    const hits = searchHelp("run sheet");
    expect(hits[0]).toMatchObject({ kind: "page", item: { path: "/dashboard/run-sheet" } });
    expect(searchHelp("run sheet zzzzqqq")).toEqual([]);
  });

  it("is case-insensitive and finds FAQ answers and glossary terms", () => {
    expect(searchHelp("ADDRESS").some((h) => h.kind === "faq" && h.item.id === "who-sees-address")).toBe(true);
    expect(searchHelp("corridor").some((h) => h.kind === "term" && h.item.term === "Corridor")).toBe(true);
  });
});

describe("isHelpShortcut", () => {
  it("fires for a bare ? on the page", () => {
    expect(isHelpShortcut({ key: "?", target: { tagName: "DIV" } })).toBe(true);
    expect(isHelpShortcut({ key: "?" })).toBe(true);
  });

  it("does not fire while typing, with modifiers, or for other keys", () => {
    expect(isHelpShortcut({ key: "?", target: { tagName: "input" } })).toBe(false);
    expect(isHelpShortcut({ key: "?", target: { tagName: "TEXTAREA" } })).toBe(false);
    expect(isHelpShortcut({ key: "?", target: { tagName: "DIV", isContentEditable: true } })).toBe(false);
    expect(isHelpShortcut({ key: "?", ctrlKey: true })).toBe(false);
    expect(isHelpShortcut({ key: "/" })).toBe(false);
  });
});
