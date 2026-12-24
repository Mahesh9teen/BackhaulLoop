import { afterEach, describe, expect, it, vi } from "vitest";
import { sendAccountEmail } from "@/lib/accountMail";

vi.mock("@/lib/session", () => ({ accessToken: vi.fn(async () => "aaa.bbb.ccc") }));

afterEach(() => vi.unstubAllGlobals());

describe("sendAccountEmail", () => {
  it("posts the kind with the caller's token and returns at once", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    expect(sendAccountEmail("signin")).toBeUndefined();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/account/email");
    expect(init).toMatchObject({ method: "POST", body: JSON.stringify({ kind: "signin" }), headers: { authorization: "Bearer aaa.bbb.ccc" } });
  });

  it("swallows every failure, because an email must never break signing in", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    sendAccountEmail("welcome");
    await new Promise((r) => setTimeout(r, 20));
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
