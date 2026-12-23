import { describe, expect, it, vi } from "vitest";
import { confirmsErase, describeSession, ERASE_PHRASE, eraseErrorMessage, exportFilename } from "@/lib/accountData";
import { handleAccountErase, type AccountEraseDeps } from "@/lib/accountErase";

const TOKEN = "aaa.bbb.ccc";
const post = (body: unknown, token: string | null = TOKEN) => new Request("https://app.test/api/account/delete", {
  method: "POST", headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
const deps = (over: Partial<AccountEraseDeps> = {}): AccountEraseDeps => ({
  allow: () => true, clientKey: () => "ip",
  whoami: vi.fn(async () => ({ data: "user-1", error: null })),
  erase: vi.fn(async () => ({ data: { photo_keys: ["handoffs/r1/pickup-a.jpg", "other/x.jpg", 7], cancelled_loops: 2 }, error: null })),
  deletePhotos: vi.fn(async (keys: string[]) => keys.length),
  deleteUser: vi.fn(async () => ({ error: null })),
  log: vi.fn(),
  ...over,
});
const body = async (r: Response) => (await r.json()) as Record<string, unknown>;

describe("handleAccountErase", () => {
  it("deletes data, then photos, then the sign-in record, using the id from the verified token", async () => {
    const d = deps();
    const res = await handleAccountErase(post({ confirm: ERASE_PHRASE }), d);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await body(res)).toEqual({ ok: true, cancelledLoops: 2, photosDeleted: 1, photosPending: 0 });
    expect(d.erase).toHaveBeenCalledWith("user-1");
    expect(d.deletePhotos).toHaveBeenCalledWith(["handoffs/r1/pickup-a.jpg"]);
    expect(d.deleteUser).toHaveBeenCalledWith("user-1");
    const order = [d.whoami, d.erase, d.deletePhotos, d.deleteUser].map((f) => (f as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("is rate limited, needs a bearer token and a typed confirmation, and touches nothing otherwise", async () => {
    const d = deps({ allow: () => false });
    expect((await handleAccountErase(post({ confirm: ERASE_PHRASE }), d)).status).toBe(429);
    const e = deps();
    expect((await handleAccountErase(post({ confirm: ERASE_PHRASE }, null), e)).status).toBe(401);
    for (const bad of [{}, { confirm: "delete me" }, { confirm: true }, "not json"]) {
      const res = await handleAccountErase(post(bad), e);
      expect(res.status).toBe(400);
      expect(await body(res)).toEqual({ error: "confirmation_required" });
    }
    expect(e.whoami).not.toHaveBeenCalled();
    expect(e.erase).not.toHaveBeenCalled();
  });

  it("accepts the phrase with surrounding spaces and rejects a forged or unreadable token", async () => {
    expect((await handleAccountErase(post({ confirm: `  ${ERASE_PHRASE} ` }), deps())).status).toBe(200);
    for (const whoami of [vi.fn(async () => ({ data: null, error: { message: "jwt" } })), vi.fn(async () => { throw new Error("down"); })]) {
      const d = deps({ whoami });
      expect((await handleAccountErase(post({ confirm: ERASE_PHRASE }), d)).status).toBe(401);
      expect(d.erase).not.toHaveBeenCalled();
    }
  });

  it("answers 409 and stops while a loop is confirmed, leaving photos and the sign-in record alone", async () => {
    const d = deps({ erase: vi.fn(async () => ({ data: null, error: { message: "active_loops" } })) });
    const res = await handleAccountErase(post({ confirm: ERASE_PHRASE }), d);
    expect(res.status).toBe(409);
    expect(await body(res)).toEqual({ error: "active_loops" });
    expect(d.deletePhotos).not.toHaveBeenCalled();
    expect(d.deleteUser).not.toHaveBeenCalled();
  });

  it("reports other database failures as 502 without leaking the message", async () => {
    for (const erase of [vi.fn(async () => ({ data: null, error: { message: "relation secret_table missing" } })), vi.fn(async () => { throw new Error("boom"); })]) {
      const d = deps({ erase });
      const res = await handleAccountErase(post({ confirm: ERASE_PHRASE }), d);
      expect(res.status).toBe(502);
      expect(JSON.stringify(await body(res))).not.toContain("secret_table");
      expect(d.deleteUser).not.toHaveBeenCalled();
    }
  });

  it("still removes the sign-in record when photo cleanup fails, and says how many photos are left", async () => {
    const d = deps({ deletePhotos: vi.fn(async () => { throw new Error("denied"); }) });
    const res = await handleAccountErase(post({ confirm: ERASE_PHRASE }), d);
    expect(await body(res)).toMatchObject({ ok: true, photosDeleted: 0, photosPending: 1 });
    expect(d.deleteUser).toHaveBeenCalled();
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining("handoffs/r1/pickup-a.jpg"));
  });

  it("skips storage when there are no photos and tolerates a missing count", async () => {
    const d = deps({ erase: vi.fn(async () => ({ data: { photo_keys: [] }, error: null })) });
    expect(await body(await handleAccountErase(post({ confirm: ERASE_PHRASE }), d))).toEqual({ ok: true, cancelledLoops: 0, photosDeleted: 0, photosPending: 0 });
    expect(d.deletePhotos).not.toHaveBeenCalled();
  });

  it("answers 502 so the person can retry when the sign-in record cannot be removed", async () => {
    for (const deleteUser of [vi.fn(async () => ({ error: { code: "x" } })), vi.fn(async () => { throw new Error("net"); })]) {
      const res = await handleAccountErase(post({ confirm: ERASE_PHRASE }), deps({ deleteUser }));
      expect(res.status).toBe(502);
      expect(await body(res)).toEqual({ error: "account_removal_failed" });
    }
  });
});

describe("account data helpers", () => {
  it("requires the exact word to confirm deletion, ignoring surrounding spaces only", () => {
    expect(confirmsErase("DELETE")).toBe(true);
    expect(confirmsErase("  DELETE ")).toBe(true);
    for (const wrong of ["delete", "DELET", "DELETE ME", ""]) expect(confirmsErase(wrong)).toBe(false);
  });

  it("names the export file by date only", () => {
    expect(exportFilename(new Date("2026-12-24T23:59:59Z"))).toBe("backhaulloop-my-data-2026-12-24.json");
  });

  it("summarises a user agent without guessing", () => {
    expect(describeSession("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36 Edg/126")).toBe("Edge on Windows");
    expect(describeSession("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605 Version/17 Safari/604")).toBe("Safari on iOS");
    expect(describeSession("Mozilla/5.0 (Linux; Android 14) Chrome/126 Mobile Safari/537")).toBe("Chrome on Android");
    expect(describeSession("Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0")).toBe("Firefox on Linux");
    expect(describeSession("curl/8.0")).toBe("Unknown device");
    expect(describeSession(undefined)).toBe("Unknown device");
  });

  it("explains each refusal and falls back safely", () => {
    expect(eraseErrorMessage("active_loops")).toMatch(/confirmed loop/);
    expect(eraseErrorMessage("account_removal_failed")).toMatch(/again/);
    expect(eraseErrorMessage("something_new")).toMatch(/could not delete/);
    expect(eraseErrorMessage(undefined)).toMatch(/could not delete/);
  });
});
