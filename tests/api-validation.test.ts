import { describe, expect, it } from "vitest";
import { fallbackTranslate, isLangCode } from "@/lib/translateCore";
import { bearerToken, MAX_NOTE_LENGTH, parseHandoffBody, parseTranslateBody } from "@/lib/validate";

describe("fallback translation", () => {
  it("translates known handling phrases, longest first", () => {
    expect(fallbackTranslate("Keep chilled at 4°C. Do not stack.", "es")).toBe("Mantener refrigerado a 4 °C. No apilar.");
    expect(fallbackTranslate("Fresh bread, nut-free", "vi")).toBe("Bánh mì tươi, không chứa hạt");
  });

  it("never fabricates: unknown text passes through, English is untouched", () => {
    expect(fallbackTranslate("Ring the blue bell", "fr")).toBe("Ring the blue bell");
    expect(fallbackTranslate("Keep upright", "en")).toBe("Keep upright");
  });

  it("recognises supported languages only", () => {
    expect(isLangCode("es")).toBe(true);
    expect(isLangCode("xx")).toBe(false);
    expect(isLangCode("constructor")).toBe(false);
    expect(isLangCode(undefined)).toBe(false);
  });
});

describe("request validation", () => {
  it("accepts a valid translate body and trims text", () => {
    expect(parseTranslateBody({ text: "  Keep upright ", target: "es" })).toEqual({
      ok: true,
      value: { text: "Keep upright", target: "es" },
    });
  });

  it.each([
    [null, "JSON object"],
    [{ text: "", target: "es" }, "required"],
    [{ text: "x".repeat(MAX_NOTE_LENGTH + 1), target: "es" }, "at most"],
    [{ text: "hi", target: "zz" }, "supported"],
  ])("rejects bad translate body %#", (body, message) => {
    const r = parseTranslateBody(body);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(message);
  });

  const id = "00000000-0000-0000-0000-0000000000b1";
  it("accepts a valid handoff body", () => {
    expect(parseHandoffBody({ requestId: id, stage: "pickup", contentType: "image/jpeg", sizeBytes: 1024 }, ["image/jpeg"]).ok).toBe(true);
  });

  it.each([
    [{ requestId: "nope", stage: "pickup", contentType: "image/jpeg", sizeBytes: 1024 }, "UUID"],
    [{ requestId: id, stage: "teleport", contentType: "image/jpeg", sizeBytes: 1024 }, "stage"],
    [{ requestId: id, stage: "pickup", contentType: "text/html", sizeBytes: 1024 }, "image type"],
    [{ requestId: id, stage: "pickup", contentType: "image/jpeg", sizeBytes: 0 }, "between 1 byte"],
    [{ requestId: id, stage: "pickup", contentType: "image/jpeg", sizeBytes: 10 * 1024 * 1024 + 1 }, "between 1 byte"],
    ["string", "JSON object"],
  ])("rejects bad handoff body %#", (body, message) => {
    const r = parseHandoffBody(body, ["image/jpeg"]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(message);
  });

  it("extracts only well-formed bearer JWTs", () => {
    expect(bearerToken("Bearer aaa.bbb.ccc")).toBe("aaa.bbb.ccc");
    expect(bearerToken("Bearer not-a-jwt")).toBeNull();
    expect(bearerToken("Basic aaa.bbb.ccc")).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});
