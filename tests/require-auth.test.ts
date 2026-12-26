// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RequireAuth } from "@/components/shell/RequireAuth";

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  account: { configured: true, ready: true, user: null as null | { id: string }, profile: null as null | object, error: null as string | null },
}));
vi.mock("@/components/shell/AccountProvider", () => ({ useAccount: () => ({ ...mocks.account, refresh: mocks.refresh }) }));
vi.mock("@/components/account/AuthForm", () => ({ AuthForm: () => createElement("div", { "data-testid": "auth-form" }, "AUTH FORM") }));

let root: Root, container: HTMLDivElement;
const render = async () => { await act(async () => root.render(createElement(RequireAuth, { needsProfile: false } as ComponentProps<typeof RequireAuth>, createElement("p", null, "SECRET PAGE")))); };
const text = () => container.textContent ?? "";

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.refresh.mockReset();
  Object.assign(mocks.account, { configured: true, ready: true, user: null, profile: null, error: null });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe("RequireAuth when signed out", () => {
  it("explains that the sign-in is per address and browser, and shows the form instead of the page", async () => {
    await render();
    expect(container.querySelector('[data-testid="signed-out-note"]')?.textContent).toContain("not signed in on this browser");
    expect(container.querySelector('[data-testid="signed-out-note"]')?.textContent).toContain("preview link");
    expect(text()).toContain("AUTH FORM");
    expect(text()).not.toContain("SECRET PAGE");
  });

  it("says when the session check itself failed, and offers a retry rather than blaming the person", async () => {
    mocks.account.error = "Failed to fetch";
    await render();
    const note = container.querySelector('[data-testid="signed-out-note"]')!;
    expect(note.textContent).toContain("couldn't check your sign-in (Failed to fetch)");
    expect(note.textContent).not.toContain("not signed in on this browser");
    await act(async () => note.querySelector("button")!.click());
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("shows the page when signed in, with no sign-in note", async () => {
    mocks.account.user = { id: "u1" };
    await render();
    expect(text()).toContain("SECRET PAGE");
    expect(container.querySelector('[data-testid="signed-out-note"]')).toBeNull();
  });
});
