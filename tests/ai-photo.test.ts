import { describe, expect, it } from "vitest";
import { LEVEL_TEXT, parsePhotoVerdict, photoUserPrompt, verdictLevel, verdictNotes, type PhotoVerdict } from "@/lib/aiPhoto";

const good = (over: Record<string, unknown> = {}) => ({
  goodsVisible: "yes", matchesDeclared: "yes", packaging: "sealed", imageQuality: "good", peopleOrFaces: false, personalDataVisible: false,
  concerns: [], summary: "Two sealed crates on a loading bay.", ...over,
});

describe("photo verdict parsing", () => {
  it("keeps a clean reply as given", () => {
    const verdict = parsePhotoVerdict(good())!;
    expect(verdict).toMatchObject({ goodsVisible: "yes", packaging: "sealed", imageQuality: "good", peopleOrFaces: false, personalDataVisible: false });
    expect(verdictLevel(verdict)).toBe("ok");
    expect(verdictNotes(verdict)).toEqual([]);
  });

  it("turns missing or invalid answers into the conservative one, so a sloppy reply can only ask for more review", () => {
    const verdict = parsePhotoVerdict({ goodsVisible: "definitely", packaging: "wrapped", summary: 42 })!;
    expect(verdict).toMatchObject({ goodsVisible: "unclear", matchesDeclared: "unclear", packaging: "unclear", imageQuality: "poor", peopleOrFaces: true, personalDataVisible: true });
    expect(verdict.summary).toBe("No summary was returned.");
    expect(verdictLevel(verdict)).toBe("review");
  });

  it("bounds free text and strips control characters", () => {
    const verdict = parsePhotoVerdict(good({ summary: "s".repeat(500), concerns: ["a\u0000b", "", "c".repeat(300), 7, "d", "e", "f", "g"] }))!;
    expect(verdict.summary).toHaveLength(240);
    expect(verdict.concerns).toHaveLength(5);
    expect(verdict.concerns[0]).toBe("a b");
    expect(verdict.concerns[1]).toHaveLength(140);
  });

  it.each([[null], ["text"], [[1]], [undefined]])("rejects a non-object reply %#", (value) => {
    expect(parsePhotoVerdict(value)).toBeNull();
  });
});

describe("verdict level and notes", () => {
  const level = (over: Record<string, unknown>) => verdictLevel(parsePhotoVerdict(good(over))!);

  it("flags a possible problem for missing goods, a mismatch or damage", () => {
    expect(level({ goodsVisible: "no" })).toBe("concern");
    expect(level({ matchesDeclared: "no" })).toBe("concern");
    expect(level({ packaging: "damaged" })).toBe("concern");
  });

  it("asks for a second look when unsure, when the photo is poor, or when people or personal data may be visible", () => {
    for (const over of [{ goodsVisible: "unclear" }, { matchesDeclared: "unclear" }, { packaging: "unclear" }, { imageQuality: "poor" }, { peopleOrFaces: true }, { personalDataVisible: true }]) {
      expect(level(over)).toBe("review");
    }
    expect(Object.keys(LEVEL_TEXT)).toEqual(["ok", "review", "concern"]);
  });

  it("explains privacy and quality problems in plain words", () => {
    const notes = verdictNotes(parsePhotoVerdict(good({ peopleOrFaces: true, personalDataVisible: true, imageQuality: "poor", packaging: "damaged", goodsVisible: "no", matchesDeclared: "no" }))!);
    expect(notes).toHaveLength(6);
    expect(notes.join(" ")).toContain("retaking the photo without people");
    expect(notes.join(" ")).toContain("Personal information");
  });
});

describe("photo prompt", () => {
  it("passes the declared note as bounded data without angle brackets and states the stage and weight", () => {
    const prompt = photoUserPrompt({ handlingNote: "Keep <upright>   please\n" + "x".repeat(400), payloadKg: 12.5, stage: "delivery" });
    expect(prompt).toContain("Handoff stage: delivery. Declared weight: 12.5 kg.");
    expect(prompt).toContain("<declared>");
    expect(prompt.split("<declared>")[1].split("</declared>")[0]).not.toMatch(/[<>]/);
    expect(prompt.length).toBeLessThan(700);
  });
});

export type { PhotoVerdict };
