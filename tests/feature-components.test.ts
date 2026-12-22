// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GettingStarted } from "@/components/dashboard/GettingStarted";
import { HelpCenter } from "@/components/dashboard/HelpCenter";
import { ImpactCard } from "@/components/dashboard/ImpactCard";
import { FeedbackDialog } from "@/components/shell/FeedbackDialog";
import { PageHelpButton } from "@/components/shell/PageHelp";
import { ProductTour } from "@/components/shell/ProductTour";
import { OPEN_FEEDBACK_EVENT, START_TOUR_EVENT } from "@/lib/appEvents";

const mocks = vi.hoisted(() => ({
  pathname: "/dashboard",
  push: vi.fn(),
  toast: vi.fn(),
  account: { user: null as null | { id: string; email: string }, profile: null as null | { business_name: string }, ledger: [] as Array<{ loops: number }>, refreshKey: 0 },
  select: vi.fn(),
}));

vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname, useRouter: () => ({ push: mocks.push }) }));
// Exit animations never finish under happy-dom, so render motion elements as plain ones.
vi.mock("framer-motion", async () => {
  const React = await import("react");
  const animationProps = ["initial", "animate", "exit", "transition", "layoutId", "drag", "dragConstraints", "dragElastic", "onDragEnd", "whileHover", "whileTap"];
  const plain = (tag: string) => {
    const Plain = React.forwardRef<unknown, Record<string, unknown>>((props, ref) => {
      const rest = Object.fromEntries(Object.entries(props).filter(([key]) => !animationProps.includes(key)));
      return React.createElement(tag, { ...rest, ref });
    });
    Plain.displayName = `motion.${tag}`;
    return Plain;
  };
  const motion = new Proxy({}, { get: (_target, tag: string) => plain(tag) });
  const passthrough = ({ children }: { children?: unknown }) => children;
  return { motion, AnimatePresence: passthrough, MotionConfig: passthrough };
});
vi.mock("@/components/command/CommandProvider", () => ({ useRegisterCommands: () => undefined }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/components/shell/AccountProvider", () => ({ useAccount: () => mocks.account }));
vi.mock("@/lib/backend", () => ({ backend: () => ({ from: () => ({ select: () => mocks.select() }) }) }));

let root: Root, container: HTMLDivElement;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const render = async (node: Parameters<Root["render"]>[0]) => { await act(async () => root.render(node)); await flush(); };
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const press = (key: string, target: EventTarget = document.body, init: KeyboardEventInit = {}) => act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })); });
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const button = (label: string) => [...document.querySelectorAll<HTMLElement>("button, a")].find((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } });
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.clear();
  mocks.pathname = "/dashboard";
  mocks.push.mockReset();
  mocks.toast.mockReset();
  mocks.select.mockReset().mockReturnValue({ limit: async () => ({ data: [] }), eq: () => ({ limit: async () => ({ data: [] }) }) });
  Object.assign(mocks.account, { user: null, profile: null, ledger: [], refreshKey: 0 });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("GettingStarted", () => {
  it("shows a guest zero progress, locks account steps and can be dismissed for good", async () => {
    await render(createElement(GettingStarted));
    const bar = container.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute("aria-valuenow")).toBe("0");
    expect(container.textContent).toContain("0 of 6 done");
    expect(container.textContent?.match(/Sign in first/g)).toHaveLength(4);

    await click(button("Dismiss getting started checklist")!);
    expect(container.querySelector('[data-testid="getting-started"]')).toBeNull();
    expect(window.localStorage.getItem("bhl-onboarding")).toBe("hidden");
  });

  it("derives progress from real activity: simulator flag, profile, posted trip and closed loop", async () => {
    window.localStorage.setItem("bhl-simulator-run", "1");
    Object.assign(mocks.account, { user: { id: "u1", email: "me@example.com" }, profile: { business_name: "Hearth" }, ledger: [{ loops: 2 }] });
    mocks.select.mockReturnValue({ limit: async () => ({ data: [{ id: "leg" }] }), eq: () => ({ limit: async () => ({ data: [] }) }) });
    await render(createElement(GettingStarted));
    expect(container.textContent).toContain("5 of 6 done");
    expect(container.textContent).toContain("next: Post a delivery");
    expect(container.querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow")).toBe("83");
  });

  it("leaves steps unchecked if the lookup fails", async () => {
    Object.assign(mocks.account, { user: { id: "u1", email: "me@example.com" }, profile: { business_name: "Hearth" } });
    mocks.select.mockImplementation(() => { throw new Error("offline"); });
    await render(createElement(GettingStarted));
    expect(container.textContent).toContain("2 of 6 done");
  });
});

describe("ImpactCard", () => {
  const impact = { title: "Demo", loops: 2, savedUsd: 10, emptyKm: 4, co2Kg: 1, note: "Illustrative" };

  it("copies the summary text to the clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await render(createElement(ImpactCard, { impact }));
    await click(button("Copy summary")!);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("2 pooled loops · $10.00 saved"));
    expect(button("Copied")).toBeTruthy();
  });

  it("explains when the browser blocks the clipboard", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
    await render(createElement(ImpactCard, { impact }));
    await click(button("Copy summary")!);
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ tone: "error", title: "Couldn't copy" }));
  });
});

describe("FeedbackDialog", () => {
  it("opens on request, enables the GitHub link only once there is a message, and closes on Escape", async () => {
    mocks.pathname = "/dashboard/roi";
    await render(createElement(FeedbackDialog));
    expect(dialog()).toBeNull();

    await act(async () => { window.dispatchEvent(new Event(OPEN_FEEDBACK_EVENT)); });
    expect(dialog()?.textContent).toContain("You review it there");
    expect(document.querySelector("a.btn.primary")).toBeNull();

    const textarea = document.querySelector<HTMLTextAreaElement>("#fb-message")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "The slider jumps");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const link = document.querySelector<HTMLAnchorElement>("a.btn.primary")!;
    expect(link.rel).toBe("noopener noreferrer");
    expect(link.target).toBe("_blank");
    const url = new URL(link.href);
    expect(url.searchParams.get("body")).toContain("Page: /dashboard/roi");
    expect(url.searchParams.get("title")).toBe("[idea] The slider jumps");

    await press("Escape");
    expect(dialog()).toBeNull();
  });
});

describe("PageHelpButton", () => {
  it("opens page help on ?, ignores ? typed into a field, and closes on Escape", async () => {
    mocks.pathname = "/dashboard/roi";
    await render(createElement(PageHelpButton));
    const field = document.createElement("input");
    document.body.append(field);
    await press("?", field);
    expect(dialog()).toBeNull();

    await press("?");
    expect(dialog()?.getAttribute("aria-labelledby")).toBeTruthy();
    expect(dialog()?.textContent).toContain("Help: ROI calculator");

    await press("Escape");
    expect(dialog()).toBeNull();
  });
});

describe("HelpCenter actions", () => {
  it("lets the visitor replay the tour or send feedback", async () => {
    await render(createElement(HelpCenter));
    const tour = vi.fn();
    const feedback = vi.fn();
    window.addEventListener(START_TOUR_EVENT, tour);
    window.addEventListener(OPEN_FEEDBACK_EVENT, feedback);
    await click(button("Take the tour")!);
    await click(button("Send feedback")!);
    expect(tour).toHaveBeenCalledTimes(1);
    expect(feedback).toHaveBeenCalledTimes(1);
    expect(container.querySelector('input[type="search"]')!.getAttribute("aria-label")).toBe("Search help");
  });
});

describe("ProductTour", () => {
  const stubTargets = (...names: string[]) => {
    for (const name of names) {
      const el = document.createElement("div");
      el.setAttribute("data-tour", name);
      el.getClientRects = () => [{}] as unknown as DOMRectList;
      document.body.append(el);
    }
  };

  it("walks the visible steps, announces progress and remembers that it was seen", async () => {
    mocks.pathname = "/dashboard/simulator";
    window.localStorage.setItem("bhl-tour", "done");
    stubTargets("run", "nav", "search", "help", "account");
    await render(createElement(ProductTour));
    expect(dialog()).toBeNull();

    await act(async () => { window.dispatchEvent(new Event(START_TOUR_EVENT)); });
    expect(dialog()?.textContent).toContain("Step 1 of 5");
    expect(dialog()?.textContent).toContain("Run the match");
    expect(button("Back")).toBeUndefined();

    await click(button("Next")!);
    expect(dialog()?.textContent).toContain("Step 2 of 5");
    expect(button("Back")).toBeTruthy();

    for (let i = 0; i < 3; i++) await click(button("Next")!);
    expect(dialog()?.textContent).toContain("Step 5 of 5");
    await click(button("Done")!);
    expect(dialog()).toBeNull();
    expect(window.localStorage.getItem("bhl-tour")).toBe("done");
  });

  it("skips steps whose target is not on screen and can be skipped or escaped", async () => {
    mocks.pathname = "/dashboard/simulator";
    window.localStorage.setItem("bhl-tour", "done");
    stubTargets("nav", "help");
    await render(createElement(ProductTour));
    await act(async () => { window.dispatchEvent(new Event(START_TOUR_EVENT)); });
    expect(dialog()?.textContent).toContain("Step 1 of 2");
    await press("Escape");
    expect(dialog()).toBeNull();
  });

  it("starts by itself for a first-time visitor on the simulator, and not for a returning one", async () => {
    vi.useFakeTimers();
    mocks.pathname = "/dashboard/simulator";
    stubTargets("run", "help");
    await render(createElement(ProductTour));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(dialog()?.textContent).toContain("Step 1 of 2");

    await click(button("Skip tour")!);
    expect(window.localStorage.getItem("bhl-tour")).toBe("done");
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(createElement(ProductTour));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(dialog()).toBeNull();
  });

  it("sends a replay request from another page to the simulator", async () => {
    mocks.pathname = "/dashboard/help";
    await render(createElement(ProductTour));
    await act(async () => { window.dispatchEvent(new Event(START_TOUR_EVENT)); });
    expect(mocks.push).toHaveBeenCalledWith("/dashboard/simulator?tour=1");
    expect(dialog()).toBeNull();
  });
});
