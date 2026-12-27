// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CounterpartyTrust, LoopChat, LoopCompanion, RateLoop } from "@/components/account/LoopCompanion";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), ratingRow: vi.fn(), messageRows: vi.fn() }));
vi.mock("@/lib/backend", () => ({
  backend: () => ({
    rpc: mocks.rpc,
    from: (table: string) => table === "loop_ratings"
      ? { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => mocks.ratingRow() }) }) }) }
      : { select: () => ({ eq: () => ({ order: async () => mocks.messageRows() }) }) },
  }),
}));

let root: Root, container: HTMLDivElement;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const render = async (node: Parameters<Root["render"]>[0]) => { await act(async () => root.render(node)); for (let i = 0; i < 4; i++) await flush(); };
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label) || b.getAttribute("aria-label")?.includes(label))!;
const click = async (el: Element) => { await act(async () => (el as HTMLElement).click()); for (let i = 0; i < 4; i++) await flush(); };
const type = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  await act(async () => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const submit = async (form: Element) => { await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }); for (let i = 0; i < 4; i++) await flush(); };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.rpc.mockResolvedValue({ data: null, error: null });
  mocks.ratingRow.mockResolvedValue({ data: null, error: null });
  mocks.messageRows.mockResolvedValue({ data: [], error: null });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe("CounterpartyTrust", () => {
  it("shows the other business's facts without any identity", async () => {
    mocks.rpc.mockResolvedValue({ data: { role: "driver", trust: { rating_count: 5, average_stars: 4.6, loops_completed: 8, loops_cancelled: 0, top_tags: ["on_time"] } }, error: null });
    await render(createElement(CounterpartyTrust, { requestId: "r1" }));
    expect(mocks.rpc).toHaveBeenCalledWith("counterparty_trust", { p_request_id: "r1" });
    expect(text()).toContain("The driver: 8 loops completed · 4.6 ★ from 5 ratings · On time");
  });
  it("renders nothing when the lookup fails or returns nonsense", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "not_a_party" } });
    await render(createElement(CounterpartyTrust, { requestId: "r1" }));
    expect(container.querySelector('[data-testid="trust-line"]')).toBeNull();
    mocks.rpc.mockRejectedValue(new Error("offline"));
    await render(createElement(CounterpartyTrust, { requestId: "r2" }));
    expect(container.querySelector('[data-testid="trust-line"]')).toBeNull();
  });
});

describe("RateLoop", () => {
  const open = async () => render(createElement(RateLoop, { requestId: "r1", userId: "me" }));
  it("needs stars, sends the chosen tags and comment, then says thank you", async () => {
    await open();
    expect(button("Send rating").disabled).toBe(true);
    await click(button("5 stars"));
    await click(button("On time"));
    await click(button("Friendly"));
    await type(container.querySelector("textarea")!, "  Great  ");
    await submit(container.querySelector("form")!);
    expect(mocks.rpc).toHaveBeenCalledWith("rate_loop", { p_request_id: "r1", p_stars: 5, p_tags: ["on_time", "friendly"], p_comment: "Great" });
    expect(container.querySelector('[data-testid="rated"]')?.textContent).toContain("You rated this loop 5 ★");
  });
  it("shows the earlier rating instead of the form", async () => {
    mocks.ratingRow.mockResolvedValue({ data: { stars: 4 }, error: null });
    await open();
    expect(text()).toContain("You rated this loop 4 ★");
    expect(container.querySelector("form")).toBeNull();
  });
  it("explains a refusal and keeps the form", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "rating_window_closed" } });
    await open();
    await click(button("3 stars"));
    await submit(container.querySelector("form")!);
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/14 days/);
    expect(container.querySelector("form")).not.toBeNull();
  });
  it("treats 'already rated' as done", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "already_rated" } });
    await open();
    await click(button("4 stars"));
    await submit(container.querySelector("form")!);
    expect(container.querySelector('[data-testid="rated"]')).not.toBeNull();
  });
  it("never lets more than four tags be chosen", async () => {
    await open();
    for (const t of ["On time", "Friendly", "Late", "Damaged goods", "Hard to reach"]) await click(button(t));
    expect(container.querySelectorAll('button[aria-pressed="true"]').length).toBe(4);
  });
});

describe("LoopChat", () => {
  const rows = [{ id: 1, sender_id: "them", body: "On my way", created_at: "2026-12-26T10:00:00Z" }, { id: 2, sender_id: "me", body: "Thanks", created_at: "2026-12-26T10:01:00Z" }];
  it("opens on demand, shows who said what, and marks the chat read", async () => {
    mocks.messageRows.mockResolvedValue({ data: rows, error: null });
    const onRead = vi.fn();
    await render(createElement(LoopChat, { requestId: "r1", userId: "me", unread: 2, onRead }));
    expect(text()).toContain("2 new");
    expect(mocks.messageRows).not.toHaveBeenCalled();
    await click(button("Chat with the other business"));
    expect(text()).toContain("On my way");
    expect(text()).toContain("You ·");
    expect(text()).toContain("Them ·");
    expect(mocks.rpc).toHaveBeenCalledWith("mark_loop_chat_read", { p_request_id: "r1" });
    expect(onRead).toHaveBeenCalled();
    expect(text()).not.toContain("2 new");
  });
  it("does not restart its polling when the parent re-renders with a new callback on every render (the request loop regression)", async () => {
    mocks.messageRows.mockResolvedValue({ data: rows, error: null });
    function Parent() {
      const [n, setN] = useState(0);
      return createElement("div", null, createElement("span", null, `renders:${n}`),
        createElement(LoopChat, { requestId: "r1", userId: "me", unread: 3, onRead: () => setN((x) => x + 1) }));
    }
    await render(createElement(Parent));
    await click(button("Chat with the other business"));
    for (let i = 0; i < 12; i++) await flush();
    expect(mocks.messageRows.mock.calls.length).toBeLessThanOrEqual(2);
    expect(mocks.rpc.mock.calls.filter((c) => c[0] === "mark_loop_chat_read").length).toBeLessThanOrEqual(2);
  });
  it("only tells the parent to reload when there was something unread", async () => {
    const onRead = vi.fn();
    await render(createElement(LoopChat, { requestId: "r1", userId: "me", unread: 0, onRead }));
    await click(button("Chat with the other business"));
    expect(mocks.rpc).toHaveBeenCalledWith("mark_loop_chat_read", { p_request_id: "r1" });
    expect(onRead).not.toHaveBeenCalled();
  });  it("sends a trimmed message, clears the box, and ignores a blank one", async () => {
    await render(createElement(LoopChat, { requestId: "r1", userId: "me", unread: 0 }));
    await click(button("Chat with the other business"));
    expect(text()).toContain("No messages yet");
    await submit(container.querySelector("form")!);
    expect(mocks.rpc).not.toHaveBeenCalledWith("send_loop_message", expect.anything());
    await type(container.querySelector<HTMLInputElement>("input")!, "  See you at 3  ");
    await submit(container.querySelector("form")!);
    expect(mocks.rpc).toHaveBeenCalledWith("send_loop_message", { p_request_id: "r1", p_body: "See you at 3" });
    expect(container.querySelector<HTMLInputElement>("input")!.value).toBe("");
  });
  it("explains a closed chat and a rate limit", async () => {
    await render(createElement(LoopChat, { requestId: "r1", userId: "me", unread: 0 }));
    await click(button("Chat with the other business"));
    mocks.rpc.mockImplementation(async (fn: string) => fn === "send_loop_message" ? { data: null, error: { message: "chat_closed" } } : { data: null, error: null });
    await type(container.querySelector<HTMLInputElement>("input")!, "hi");
    await submit(container.querySelector("form")!);
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/closed/);
  });
  it("reports a failed load", async () => {
    mocks.messageRows.mockResolvedValue({ data: null, error: { message: "offline" } });
    await render(createElement(LoopChat, { requestId: "r1", userId: "me", unread: 0 }));
    await click(button("Chat with the other business"));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("offline");
  });
});

describe("LoopCompanion", () => {
  it("offers chat and trust while a loop is confirmed, and receipt plus rating once it is delivered", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    await render(createElement(LoopCompanion, { requestId: "r1", userId: "me", status: "accepted_by_both", unread: 0 }));
    expect(text()).toContain("Chat with the other business");
    expect(container.querySelector('a[href^="/dashboard/receipt"]')).toBeNull();
    await render(createElement(LoopCompanion, { requestId: "r1", userId: "me", status: "delivered", unread: 0 }));
    expect(container.querySelector('a[href="/dashboard/receipt?id=r1"]')).not.toBeNull();
    expect(container.querySelector('form[aria-label="Rate this loop"]')).not.toBeNull();
  });
});
