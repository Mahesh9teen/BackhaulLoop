import { describe, expect, it } from "vitest";
import { readJsonBody, RequestBodyTooLargeError } from "@/lib/requestBody";

describe("bounded JSON request bodies", () => {
  it("parses valid JSON and rejects a declared oversized body before reading", async () => {
    const request = new Request("https://example.test", {
      method: "POST",
      headers: { "content-length": "20" },
      body: "{\"ok\":true}",
    });
    await expect(readJsonBody(request, 10)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
  });

  it("enforces the limit while streaming when content length is absent", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("{\"long\":\"body\"}"));
        controller.close();
      },
    });
    const request = new Request("https://example.test", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    await expect(readJsonBody(request, 5)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
  });

  it("parses bounded JSON and rejects invalid JSON", async () => {
    const request = new Request("https://example.test", { method: "POST", body: "{\"ok\":true}" });
    await expect(readJsonBody(request, 20)).resolves.toEqual({ ok: true });
    const invalid = new Request("https://example.test", { method: "POST", body: "{" });
    await expect(readJsonBody(invalid, 20)).rejects.toThrow();
  });
});
