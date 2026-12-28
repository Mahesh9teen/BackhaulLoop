// @vitest-environment happy-dom
import { createHmac, timingSafeEqual } from "node:crypto";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DevelopersPage } from "@/components/dashboard/DevelopersPage";
import { curlExample, formatWhen, keyErrorMessage, keyState, VERIFY_SNIPPET, webhookErrorMessage } from "@/lib/developers";
import { signWebhook } from "../functions/notification-dispatcher/webhook.mjs";

describe("developer helpers", () => {
  it("explains database refusals", () => {
    expect(keyErrorMessage("too_many_keys")).toMatch(/5 active keys/);
    expect(keyErrorMessage("nope")).toMatch(/could not create/);
    expect(webhookErrorMessage("invalid_webhook_url")).toMatch(/public https/);
    expect(webhookErrorMessage("webhook_limit_reached")).toMatch(/3 webhooks/);
    expect(webhookErrorMessage(undefined)).toMatch(/could not save/);
  });
  it("classifies keys and formats dates", () => {
    const now = Date.parse("2026-12-26T10:00:00Z");
    expect(keyState({ revoked_at: null, expires_at: null }, now)).toBe("active");
    expect(keyState({ revoked_at: "2026-12-01T00:00:00Z", expires_at: null }, now)).toBe("revoked");
    expect(keyState({ revoked_at: null, expires_at: "2026-12-26T09:59:59Z" }, now)).toBe("expired");
    expect(keyState({ revoked_at: null, expires_at: "2027-01-01T00:00:00Z" }, now)).toBe("active");
    expect(formatWhen(null)).toBe("never");
    expect(formatWhen("garbage")).toBe("never");
    expect(formatWhen("2026-12-26T10:00:00Z")).not.toBe("never");
    expect(curlExample("https://x.test")).toContain('Authorization: Bearer bhl_live_YOUR_KEY');
  });
  it("ships a verification snippet that really accepts our signatures and rejects tampering, replays and wrong secrets", () => {
    const source = VERIFY_SNIPPET.replace(/^import .*$/m, "").replace("export function verify", "function verify");
    const verify = new Function("createHmac", "timingSafeEqual", "Buffer", `${source}; return verify;`)(createHmac, timingSafeEqual, Buffer) as (b: string, h: string, s: string, tol?: number) => boolean;
    const body = '{"id":"n1","type":"delivered"}';
    const t = Math.floor(Date.now() / 1000);
    const header = `t=${t},v1=${signWebhook("whsec_s", t, body)}`;
    expect(verify(body, header, "whsec_s")).toBe(true);
    expect(verify(body + " ", header, "whsec_s")).toBe(false);
    expect(verify(body, header, "whsec_other")).toBe(false);
    const old = t - 3600;
    expect(verify(body, `t=${old},v1=${signWebhook("whsec_s", old, body)}`, "whsec_s")).toBe(false);
    expect(verify(body, "t=abc,v1=zz", "whsec_s")).toBe(false);
    expect(verify(body, `t=${t}`, "whsec_s")).toBe(false);
  });
});

const mocks = vi.hoisted(() => ({ keys: vi.fn(), hooks: vi.fn(), rpc: vi.fn(), write: vi.fn() }));
vi.mock("@/lib/backend", () => ({
  backend: () => ({
    rpc: mocks.rpc,
    from: (table: string) => ({ select: () => table === "api_keys" ? { order: async () => mocks.keys() } : { eq: () => ({ order: async () => mocks.hooks() }) } }),
  }),
}));
const account = vi.hoisted(() => ({ user: { id: "u1" } }));
vi.mock("@/components/shell/AccountProvider", () => ({ useAccount: () => account }));
vi.mock("@/components/shell/RequireAuth", () => ({ RequireAuth: ({ children }: { children: unknown }) => children }));

let root: Root, container: HTMLDivElement;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const render = async () => { await act(async () => root.render(createElement(DevelopersPage))); for (let i = 0; i < 6; i++) await flush(); };
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label) || b.getAttribute("aria-label")?.includes(label))!;
const click = async (el: Element) => { await act(async () => (el as HTMLElement).click()); for (let i = 0; i < 5; i++) await flush(); };
const type = async (el: HTMLInputElement, value: string) => {
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const submit = async (selector: string) => { await act(async () => { container.querySelector(selector)!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }); for (let i = 0; i < 5; i++) await flush(); };

const key = { id: "k1", name: "Accounting", prefix: "bhl_live_Ab12", created_at: "2026-12-20T10:00:00Z", last_used_at: null, expires_at: null, revoked_at: null };
const hook = { id: "h1", address: "https://hooks.acme.io/b", enabled: true, disabled_reason: null, last_delivered_at: null, created_at: "2026-12-20T10:00:00Z" };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.keys.mockResolvedValue({ data: [key], error: null });
  mocks.hooks.mockResolvedValue({ data: [hook], error: null });
  mocks.rpc.mockResolvedValue({ data: null, error: null });
  Object.defineProperty(navigator, "clipboard", { value: { writeText: mocks.write.mockResolvedValue(undefined) }, configurable: true });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe("DevelopersPage keys", () => {
  it("lists keys without ever showing more than the prefix", async () => {
    await render();
    expect(text()).toContain("Accounting");
    expect(text()).toContain("bhl_live_Ab12…");
    expect(text()).toContain("active");
  });
  it("creates a key in the browser, sends only its hash, and shows the secret exactly once", async () => {
    await render();
    await type(container.querySelector<HTMLInputElement>("#key-name")!, "  CI  ");
    await submit('form[aria-label="Create an API key"]');
    const call = mocks.rpc.mock.calls.find((c) => c[0] === "register_api_key")!;
    expect(call[1]).toMatchObject({ p_name: "CI", p_days: null });
    expect(call[1].p_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(call[1].p_prefix).toMatch(/^bhl_live_[A-Za-z0-9]{4}$/);
    const shown = container.querySelector('[data-testid="reveal"] code')!.textContent!;
    expect(shown).toMatch(/^bhl_live_[A-Za-z0-9]{40}$/);
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toContain(shown);
    await click(button("Copy"));
    expect(mocks.write).toHaveBeenCalledWith(shown);
    await click(button("I have saved it"));
    expect(container.querySelector('[data-testid="reveal"]')).toBeNull();
  });
  it("needs a name, explains refusals, and revokes", async () => {
    await render();
    await submit('form[aria-label="Create an API key"]');
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/name/);
    await type(container.querySelector<HTMLInputElement>("#key-name")!, "x");
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "too_many_keys" } });
    await submit('form[aria-label="Create an API key"]');
    await vi.waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/5 active keys/));
    expect(container.querySelector('[data-testid="reveal"]')).toBeNull();
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    await click(button("Revoke Accounting"));
    expect(mocks.rpc).toHaveBeenCalledWith("revoke_api_key", { p_id: "k1" });
  });
  it("offers no revoke button for a key that is already revoked", async () => {
    mocks.keys.mockResolvedValue({ data: [{ ...key, revoked_at: "2026-12-21T10:00:00Z" }], error: null });
    await render();
    expect(text()).toContain("revoked");
    expect(button("Revoke Accounting")).toBeUndefined();
  });
});

describe("DevelopersPage webhooks", () => {
  it("adds a webhook, shows the secret once and never asks for a stored one", async () => {
    mocks.rpc.mockResolvedValue({ data: { id: "h2", secret: "whsec_abc123" }, error: null });
    await render();
    await type(container.querySelector<HTMLInputElement>("#hook-url")!, " https://hooks.acme.io/new ");
    await submit('form[aria-label="Add a webhook"]');
    expect(mocks.rpc).toHaveBeenCalledWith("register_webhook", { p_url: "https://hooks.acme.io/new" });
    expect(container.querySelector('[data-testid="reveal"] code')?.textContent).toBe("whsec_abc123");
  });
  it("explains a refused address and an empty field", async () => {
    await render();
    await submit('form[aria-label="Add a webhook"]');
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/https address/);
    await type(container.querySelector<HTMLInputElement>("#hook-url")!, "http://x");
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "invalid_webhook_url" } });
    await submit('form[aria-label="Add a webhook"]');
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/public https/);
  });
  it("sends a test event, toggles, rotates and removes", async () => {
    await render();
    await click(button("Send test event"));
    expect(mocks.rpc).toHaveBeenCalledWith("request_test_notification");
    expect(text()).toContain("test event was queued");
    await click(button("Turn off"));
    expect(mocks.rpc).toHaveBeenCalledWith("set_notification_channel_enabled", { p_id: "h1", p_enabled: false });
    mocks.rpc.mockResolvedValue({ data: "whsec_newsecret", error: null });
    await click(button("New secret"));
    expect(mocks.rpc).toHaveBeenCalledWith("rotate_webhook_secret", { p_id: "h1" });
    expect(container.querySelector('[data-testid="reveal"] code')?.textContent).toBe("whsec_newsecret");
    await click(button("Remove https://hooks.acme.io/b"));
    expect(mocks.rpc).toHaveBeenCalledWith("remove_notification_channel", { p_id: "h1" });
  });
  it("says when a webhook was turned off because its endpoint is gone", async () => {
    mocks.hooks.mockResolvedValue({ data: [{ ...hook, enabled: false, disabled_reason: "endpoint_gone" }], error: null });
    await render();
    expect(text()).toContain("turned off: endpoint gone");
    expect(text()).toContain("Turn on");
  });
  it("documents the endpoints and the signature check", async () => {
    await render();
    expect(text()).toContain("GET /api/v1/ledger");
    expect(text()).toContain("BackhaulLoop-Signature");
    expect(text()).toContain("timingSafeEqual");
  });
});
