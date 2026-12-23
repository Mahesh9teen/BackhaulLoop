// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountDeletedNotice, DataExportCard, DeleteAccountCard, SessionsCard } from "@/components/account/PrivacyData";
import { PrivacyDataPage } from "@/components/dashboard/AccountPages";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), listSessions: vi.fn(), revokeSession: vi.fn(), revokeOtherSessions: vi.fn(), revokeSessions: vi.fn(),
  authedJson: vi.fn(), signOut: vi.fn(), download: vi.fn(), user: { id: "u1" } as { id: string } | null,
}));
vi.mock("@/lib/backend", () => ({
  backend: () => ({ rpc: mocks.rpc, auth: {
    listSessions: mocks.listSessions, revokeSession: mocks.revokeSession, revokeOtherSessions: mocks.revokeOtherSessions, revokeSessions: mocks.revokeSessions,
  } }),
}));
vi.mock("@/lib/session", () => ({ authedJson: mocks.authedJson }));
vi.mock("@/components/ui/downloadCsv", () => ({ downloadFile: mocks.download }));
vi.mock("@/components/shell/AccountProvider", () => ({ useAccount: () => ({ signOut: mocks.signOut, user: mocks.user, profile: null, contact: null, bump: vi.fn() }) }));
vi.mock("@/components/shell/RequireAuth", () => ({ RequireAuth: ({ children }: { children: unknown }) => (mocks.user ? children : "SIGN IN FORM") }));

let root: Root, container: HTMLDivElement;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const render = async (node: Parameters<Root["render"]>[0]) => { await act(async () => root.render(node)); for (let i = 0; i < 4; i++) await flush(); };
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label))!;
const click = async (el: Element) => { await act(async () => (el as HTMLElement).click()); for (let i = 0; i < 4; i++) await flush(); };
const type = async (el: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const submit = async (form: Element) => { await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }); for (let i = 0; i < 4; i++) await flush(); };

const session = (id: string, updatedAt: string, userAgent = "Mozilla/5.0 (Windows NT 10.0) Chrome/126 Safari/537") =>
  ({ id, token: `tok-${id}`, userId: "u1", createdAt: "2026-12-20T10:00:00Z", updatedAt, expiresAt: "2027-01-20T10:00:00Z", userAgent });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const m of [mocks.rpc, mocks.listSessions, mocks.revokeSession, mocks.revokeOtherSessions, mocks.revokeSessions, mocks.authedJson, mocks.signOut, mocks.download]) m.mockReset();
  mocks.user = { id: "u1" };
  mocks.signOut.mockResolvedValue(undefined);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe("DataExportCard", () => {
  it("downloads the document the database builds for the caller", async () => {
    mocks.rpc.mockResolvedValue({ data: { account_id: "u1", trips: [] }, error: null });
    await render(createElement(DataExportCard));
    await click(button("Download my data"));
    expect(mocks.rpc).toHaveBeenCalledWith("export_my_data");
    expect(mocks.download).toHaveBeenCalledWith(expect.stringMatching(/^backhaulloop-my-data-\d{4}-\d{2}-\d{2}\.json$/), expect.stringContaining('"account_id": "u1"'), "application/json");
    expect(text()).toContain("downloading");
  });

  it("says so and downloads nothing when the export fails", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "permission denied" } });
    await render(createElement(DataExportCard));
    await click(button("Download my data"));
    expect(mocks.download).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("could not build your export");
  });
});

describe("SessionsCard", () => {
  it("lists sessions newest first with a readable device and ends one", async () => {
    mocks.listSessions.mockResolvedValue({ data: { sessions: [session("a", "2026-12-21T10:00:00Z"), session("b", "2026-12-23T10:00:00Z", "Mozilla/5.0 (iPhone) Safari/604")] }, error: null });
    mocks.revokeSession.mockResolvedValue({ data: { success: true }, error: null });
    await render(createElement(SessionsCard));
    expect(text().indexOf("Safari on iOS")).toBeLessThan(text().indexOf("Chrome on Windows"));
    expect(text()).toContain("Most recent");
    await click(container.querySelectorAll("li button")[1]);
    expect(mocks.revokeSession).toHaveBeenCalledWith({ token: "tok-a" });
    expect(mocks.listSessions).toHaveBeenCalledTimes(2);
  });

  it("signs out of the other sessions only when there are some, and out everywhere on request", async () => {
    mocks.listSessions.mockResolvedValue({ data: { sessions: [session("a", "2026-12-21T10:00:00Z"), session("b", "2026-12-22T10:00:00Z"), session("c", "2026-12-23T10:00:00Z")] }, error: null });
    mocks.revokeOtherSessions.mockResolvedValue({ data: { success: true }, error: null });
    mocks.revokeSessions.mockResolvedValue({ data: { success: true }, error: null });
    await render(createElement(SessionsCard));
    await click(button("Sign out of 2 other sessions"));
    expect(mocks.revokeOtherSessions).toHaveBeenCalled();
    await click(button("Sign out everywhere"));
    expect(mocks.revokeSessions).toHaveBeenCalled();
  });

  it("hides the other-sessions button for a single session and reports a load failure", async () => {
    mocks.listSessions.mockResolvedValue({ data: { sessions: [session("a", "2026-12-21T10:00:00Z")] }, error: null });
    await render(createElement(SessionsCard));
    expect(button("other")).toBeUndefined();
    mocks.listSessions.mockResolvedValue({ data: null, error: { message: "offline" } });
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(createElement(SessionsCard));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("could not load your sessions");
  });

  it("shows the failure when ending a session is refused", async () => {
    mocks.listSessions.mockResolvedValue({ data: { sessions: [session("a", "2026-12-21T10:00:00Z")] }, error: null });
    mocks.revokeSession.mockResolvedValue({ data: null, error: { message: "nope" } });
    await render(createElement(SessionsCard));
    await click(container.querySelector("li button")!);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("nope");
  });
});

describe("DeleteAccountCard", () => {
  const onDeleted = vi.fn();
  const open = async () => { onDeleted.mockReset(); await render(createElement(DeleteAccountCard, { onDeleted })); await click(button("Delete my account")); };

  it("keeps the delete button disabled until the exact word is typed, and posts only the confirmation", async () => {
    mocks.authedJson.mockResolvedValue({ ok: true, cancelledLoops: 1, photosDeleted: 2, photosPending: 0 });
    await open();
    expect(button("Permanently delete").disabled).toBe(true);
    await type(container.querySelector<HTMLInputElement>("#erase-confirm")!, "delete");
    expect(button("Permanently delete").disabled).toBe(true);
    await type(container.querySelector<HTMLInputElement>("#erase-confirm")!, "DELETE");
    expect(button("Permanently delete").disabled).toBe(false);
    await submit(container.querySelector("form")!);
    expect(mocks.authedJson).toHaveBeenCalledWith("/api/account/delete", { method: "POST", body: JSON.stringify({ confirm: "DELETE" }) });
    expect(onDeleted).toHaveBeenCalledWith({ ok: true, cancelledLoops: 1, photosDeleted: 2, photosPending: 0 });
    expect(mocks.signOut).toHaveBeenCalled();
  });

  it("explains an active loop in plain words and stays on the form", async () => {
    mocks.authedJson.mockRejectedValue(new Error("active_loops"));
    await open();
    await type(container.querySelector<HTMLInputElement>("#erase-confirm")!, "DELETE");
    await submit(container.querySelector("form")!);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("confirmed loop in progress");
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("never posts without the phrase, and Keep my account closes the form", async () => {
    await open();
    await submit(container.querySelector("form")!);
    expect(mocks.authedJson).not.toHaveBeenCalled();
    await click(button("Keep my account"));
    expect(container.querySelector("form")).toBeNull();
  });

  it("still reports success when signing out fails afterwards", async () => {
    mocks.authedJson.mockResolvedValue({ ok: true, cancelledLoops: 0, photosDeleted: 0, photosPending: 0 });
    mocks.signOut.mockRejectedValue(new Error("already gone"));
    await open();
    await type(container.querySelector<HTMLInputElement>("#erase-confirm")!, "DELETE");
    await submit(container.querySelector("form")!);
    expect(onDeleted).toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
});

describe("AccountDeletedNotice", () => {
  it("says what happened to loops and any photos that could not be removed", async () => {
    await render(createElement(AccountDeletedNotice, { result: { ok: true, cancelledLoops: 2, photosDeleted: 0, photosPending: 2 } }));
    expect(text()).toContain("Your account has been deleted");
    expect(text()).toContain("2 proposed loops were cancelled");
    expect(text()).toContain("2 proof photos could not be removed");
  });

  it("stays quiet about loops and photos when there were none", async () => {
    await render(createElement(AccountDeletedNotice, { result: { ok: true, cancelledLoops: 0, photosDeleted: 1, photosPending: 0 } }));
    expect(text()).not.toContain("cancelled");
    expect(text()).not.toContain("photo");
  });
});

describe("PrivacyDataPage", () => {
  it("asks guests to sign in and keeps the deletion notice on screen after the session ends", async () => {
    mocks.user = null;
    await render(createElement(PrivacyDataPage));
    expect(text()).toContain("SIGN IN FORM");

    mocks.user = { id: "u1" };
    mocks.listSessions.mockResolvedValue({ data: { sessions: [] }, error: null });
    mocks.authedJson.mockResolvedValue({ ok: true, cancelledLoops: 0, photosDeleted: 0, photosPending: 0 });
    mocks.signOut.mockImplementation(async () => { mocks.user = null; });
    await render(createElement(PrivacyDataPage));
    await click(button("Delete my account"));
    await type(container.querySelector<HTMLInputElement>("#erase-confirm")!, "DELETE");
    await submit(container.querySelector("form")!);
    await render(createElement(PrivacyDataPage));
    expect(text()).toContain("Your account has been deleted");
    expect(text()).not.toContain("SIGN IN FORM");
  });
});
