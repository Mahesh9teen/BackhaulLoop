// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NotificationSettingsPage } from "@/components/dashboard/NotificationSettings";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), rows: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/backend", () => ({
  backend: () => ({ rpc: mocks.rpc, from: () => ({ select: () => ({ order: async () => mocks.rows() }) }) }),
}));
vi.mock("@/components/shell/AccountProvider", () => ({ useAccount: () => ({ user: { id: "u1", email: "me@example.com" }, profile: { business_name: "Hearth" } }) }));
vi.mock("@/components/shell/RequireAuth", () => ({ RequireAuth: ({ children }: { children: unknown }) => children }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));

let root: Root, container: HTMLDivElement;
const channels = [
  { id: "c1", channel: "email", address: "owner@example.com", verified_at: "2026-12-17T10:00:00Z", enabled: true, disabled_reason: null, created_at: "2026-12-17T09:00:00Z", last_delivered_at: "2026-12-17T11:00:00Z" },
  { id: "c2", channel: "email", address: "new@example.com", verified_at: null, enabled: true, disabled_reason: null, created_at: "2026-12-17T09:30:00Z", last_delivered_at: null },
  { id: "c3", channel: "web_push", address: "https://fcm.example/send/very-secret-token", verified_at: "2026-12-17T10:00:00Z", enabled: false, disabled_reason: "endpoint_gone", created_at: "2026-12-17T09:40:00Z", last_delivered_at: null },
];
const flush = () => act(async () => { await Promise.resolve(); });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.rpc.mockReset().mockResolvedValue({ data: true, error: null });
  mocks.rows.mockReset().mockResolvedValue({ data: channels, error: null });
  mocks.toast.mockReset();
  window.history.replaceState(null, "", "/dashboard/notifications");
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

it("lists channels with their status and never shows a push endpoint's secret path", async () => {
  await act(async () => root.render(createElement(NotificationSettingsPage)));
  await flush();
  const text = container.textContent ?? "";
  expect(text).toContain("owner@example.com");
  expect(text).toContain("Active");
  expect(text).toContain("Waiting for email confirmation");
  expect(text).toContain("Browser or device (fcm.example)");
  expect(text).toContain("stopped accepting notifications");
  expect(text).not.toContain("very-secret-token");
  expect(text).toContain("never addresses or handling notes");
  expect(container.querySelector<HTMLInputElement>("#notify-email")!.value).toBe("me@example.com");
});

it("requests a confirmation email for the address entered", async () => {
  await act(async () => root.render(createElement(NotificationSettingsPage)));
  await flush();
  const input = container.querySelector<HTMLInputElement>("#notify-email")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "ops@example.com");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  expect(mocks.rpc).toHaveBeenCalledWith("register_email_channel", { p_email: "ops@example.com" });
});

it("confirms a channel from the emailed link once and removes the token from the URL", async () => {
  window.history.replaceState(null, "", `/dashboard/notifications?verify=${"c".repeat(64)}`);
  await act(async () => root.render(createElement(NotificationSettingsPage)));
  await flush(); await flush();
  expect(mocks.rpc).toHaveBeenCalledWith("confirm_notification_channel", { p_token: "c".repeat(64) });
  expect(container.textContent).toContain("Email confirmed");
  expect(window.location.search).toBe("");
});

it("says so plainly when a confirmation link does not work", async () => {
  mocks.rpc.mockResolvedValue({ data: false, error: null });
  window.history.replaceState(null, "", `/dashboard/notifications?verify=${"d".repeat(64)}`);
  await act(async () => root.render(createElement(NotificationSettingsPage)));
  await flush(); await flush();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("invalid, already used, expired, or belongs to another account");
});

it("explains that browser push needs a configured key and a supporting browser, and offers a test message", async () => {
  await act(async () => root.render(createElement(NotificationSettingsPage)));
  await flush();
  expect(container.textContent).toMatch(/does not support push notifications|not configured for this deployment/);
  const test = [...container.querySelectorAll("button")].find((b) => b.textContent === "Send a test notification")!;
  await act(async () => test.click());
  expect(mocks.rpc).toHaveBeenCalledWith("request_test_notification");
});
