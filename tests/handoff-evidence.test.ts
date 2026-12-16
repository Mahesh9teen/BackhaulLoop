import { describe, expect, it } from "vitest";
import { assertPhotoMetadata, imageTypeForKey, parseEvidenceBody } from "@/lib/handoffEvidence";

const body = { requestId: "10000000-0000-0000-0000-000000000001", stage: "pickup", key: "handoffs/10000000-0000-0000-0000-000000000001/pickup-a.png" };
describe("handoff evidence boundaries", () => {
  it("accepts request-specific keys and rejects mismatched stage/request paths", () => {
    expect(parseEvidenceBody(body)).toEqual(body);
    expect(() => parseEvidenceBody({ ...body, stage: "delivery" })).toThrow();
    expect(() => parseEvidenceBody({ ...body, key: body.key.replace("000001", "000002") })).toThrow();
    expect(() => parseEvidenceBody(null)).toThrow();
    expect(() => parseEvidenceBody({ ...body, requestId: "invalid" })).toThrow();
  });
  it("requires a nonempty, bounded image object with an ETag", () => {
    expect(() => assertPhotoMetadata({ ContentLength: 10, ContentType: "image/png", ETag: '"test"' })).not.toThrow();
    for (const change of [{ ContentLength: 0 }, { ContentLength: 10485761 }, { ContentType: "text/plain" }, { ETag: undefined }]) {
      expect(() => assertPhotoMetadata({ ContentLength: 10, ContentType: "image/png", ETag: '"test"', ...change })).toThrow();
    }
  });
  it("accepts exactly 10 MiB for every supported type, but rejects an unknown or nonfinite size", () => {
    for (const ContentType of ["image/jpeg", "image/png", "image/webp"]) {
      expect(() => assertPhotoMetadata({ ContentLength: 10485760, ContentType, ETag: '"synthetic"' })).not.toThrow();
    }
    for (const ContentLength of [undefined, NaN, Infinity]) {
      expect(() => assertPhotoMetadata({ ContentLength, ContentType: "image/png", ETag: '"synthetic"' })).toThrow();
    }
  });
});
describe("inline viewing", () => {
  it("derives the served image type from the key extension and refuses anything else", () => {
    expect(imageTypeForKey("handoffs/a/pickup-1.JPG")).toBe("image/jpeg");
    expect(imageTypeForKey("handoffs/a/pickup-1.png")).toBe("image/png");
    expect(imageTypeForKey("handoffs/a/pickup-1.webp")).toBe("image/webp");
    for (const key of ["handoffs/a/pickup-1.html", "handoffs/a/pickup-1.svg", "handoffs/a/pickup-1"]) expect(() => imageTypeForKey(key)).toThrow();
  });
});