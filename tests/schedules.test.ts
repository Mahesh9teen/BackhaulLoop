// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SchedulesPage } from "@/components/account/Schedules";
import {
  describeDays, describeSchedule, scheduleErrorMessage, shortTime, timeZoneChoices, toggleWeekday, validateSchedule, type ScheduleInput,
} from "@/lib/schedules";

describe("schedule helpers", () => {
  it("names day sets the way people say them", () => {
    expect(describeDays([1, 2, 3, 4, 5, 6, 7])).toBe("Every day");
    expect(describeDays([5, 4, 3, 2, 1])).toBe("Weekdays");
    expect(describeDays([7, 6])).toBe("Weekends");
    expect(describeDays([1, 3, 5, 3])).toBe("Mon, Wed, Fri");
  });
  it("toggles weekdays and keeps them sorted", () => {
    expect(toggleWeekday([1, 5], 3)).toEqual([1, 3, 5]);
    expect(toggleWeekday([1, 3, 5], 3)).toEqual([1, 5]);
  });
  it("shortens database times and describes a schedule in one line", () => {
    expect(shortTime("07:30:00")).toBe("07:30");
    expect(shortTime("whenever")).toBe("whenever");
    expect(describeSchedule({ weekdays: [1, 3], local_time: "07:30:00", tz: "Europe/London", kind: "trip", window_minutes: 120 })).toBe("Mon, Wed at 07:30 (Europe/London)");
    expect(describeSchedule({ weekdays: [6, 7], local_time: "08:00:00", tz: "UTC", kind: "delivery", window_minutes: 90 })).toBe("Weekends at 08:00 (UTC) · pickup window 90 min");
  });
  it("offers the browser zone first, without duplicates, with a fallback list", () => {
    expect(timeZoneChoices("Asia/Kolkata", () => ["Asia/Kolkata", "Europe/Paris"]).slice(0, 3)).toEqual(["Asia/Kolkata", "UTC", "Europe/Paris"]);
    expect(timeZoneChoices("Mars/Base", () => [])).toContain("Europe/London");
    expect(timeZoneChoices("UTC", () => { throw new Error("unsupported"); })[0]).toBe("UTC");
  });
  it("explains database refusals", () => {
    expect(scheduleErrorMessage("too_many_schedules")).toMatch(/10 schedules/);
    expect(scheduleErrorMessage("template_not_found")).toMatch(/no longer exists/);
    expect(scheduleErrorMessage("x")).toMatch(/could not save/);
  });
  const base: ScheduleInput = { kind: "trip", templateId: "t1", name: "Weekly", weekdays: [1], time: "07:30", tz: "UTC", windowMinutes: 120, dueMinutes: 240 };
  it("validates the form before it is sent", () => {
    expect(validateSchedule(base)).toBeNull();
    expect(validateSchedule({ ...base, templateId: "" })).toMatch(/Choose a saved trip/);
    expect(validateSchedule({ ...base, kind: "delivery", templateId: "" })).toMatch(/Choose a saved delivery/);
    expect(validateSchedule({ ...base, name: "  " })).toMatch(/name/);
    expect(validateSchedule({ ...base, weekdays: [] })).toMatch(/at least one day/);
    expect(validateSchedule({ ...base, time: "7:30" })).toMatch(/like 07:30/);
    expect(validateSchedule({ ...base, time: "24:00" })).toMatch(/like 07:30/);
    expect(validateSchedule({ ...base, kind: "delivery", windowMinutes: 5 })).toMatch(/pickup window/);
    expect(validateSchedule({ ...base, kind: "delivery", dueMinutes: 5000 })).toMatch(/allowance/);
    expect(validateSchedule({ ...base, windowMinutes: 5 })).toBeNull();
  });
});

const mocks = vi.hoisted(() => ({ schedules: vi.fn(), routes: vi.fn(), deliveries: vi.fn(), rpc: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/backend", () => ({
  backend: () => ({
    rpc: mocks.rpc,
    from: (table: string) => table === "recurring_schedules"
      ? { select: () => ({ order: async () => mocks.schedules() }), delete: () => ({ eq: async () => mocks.del() }) }
      : { select: () => ({ order: async () => (table === "route_templates" ? mocks.routes() : mocks.deliveries()) }) },
  }),
}));
const account = vi.hoisted(() => ({ user: { id: "u1" } }));
vi.mock("@/components/shell/AccountProvider", () => ({ useAccount: () => account }));
vi.mock("@/components/shell/RequireAuth", () => ({ RequireAuth: ({ children }: { children: unknown }) => children }));

let root: Root, container: HTMLDivElement;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const render = async () => { await act(async () => root.render(createElement(SchedulesPage))); for (let i = 0; i < 6; i++) await flush(); };
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label) || b.getAttribute("aria-label")?.includes(label))!;
const click = async (el: Element) => { await act(async () => (el as HTMLElement).click()); for (let i = 0; i < 5; i++) await flush(); };
const setValue = async (el: HTMLInputElement | HTMLSelectElement, value: string) => {
  await act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
};
const submit = async () => { await act(async () => { container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }); for (let i = 0; i < 5; i++) await flush(); };

const sched = { id: "s1", name: "Morning bread", kind: "delivery", weekdays: [1, 2, 3, 4, 5], local_time: "07:30:00", tz: "UTC", window_minutes: 120, due_minutes: 240, active: true, last_error: null };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.schedules.mockResolvedValue({ data: [], error: null });
  mocks.routes.mockResolvedValue({ data: [{ id: "rt1", name: "Return to farm" }], error: null });
  mocks.deliveries.mockResolvedValue({ data: [], error: null });
  mocks.rpc.mockResolvedValue({ data: null, error: null });
  mocks.del.mockResolvedValue({ error: null });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe("SchedulesPage", () => {
  it("guides the person to save a template first when there are none for the chosen kind", async () => {
    await render();
    expect(text()).toContain("No schedules yet");
    await click(button("Delivery"));
    expect(text()).toContain("None saved yet");
    expect(container.querySelector('a[href="/dashboard/deliveries"]')).not.toBeNull();
  });

  it("creates a trip schedule with the chosen days, time and zone", async () => {
    await render();
    await setValue(container.querySelector<HTMLSelectElement>("#sch-template")!, "rt1");
    await setValue(container.querySelector<HTMLInputElement>("#sch-name")!, "  Weekday return ");
    await setValue(container.querySelector<HTMLInputElement>("#sch-time")!, "06:45");
    await click(button("Friday"));
    await submit();
    expect(mocks.rpc).toHaveBeenCalledWith("create_recurring_schedule", expect.objectContaining({
      p_kind: "trip", p_template_id: "rt1", p_name: "Weekday return", p_weekdays: [1, 2, 3, 4], p_local_time: "06:45", p_window_minutes: 120, p_due_minutes: 240,
    }));
    expect(text()).toContain("Schedule saved");
  });

  it("refuses an incomplete form without calling the database, and explains a database refusal", async () => {
    await render();
    await submit();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/Choose a saved trip/);
    await setValue(container.querySelector<HTMLSelectElement>("#sch-template")!, "rt1");
    await setValue(container.querySelector<HTMLInputElement>("#sch-name")!, "Weekly");
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "too_many_schedules" } });
    await submit();
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/10 schedules/);
  });

  it("lists schedules, pauses, resumes, deletes, and runs everything now", async () => {
    mocks.schedules.mockResolvedValue({ data: [sched, { ...sched, id: "s2", name: "Old", active: false, last_error: "template gone" }], error: null });
    await render();
    expect(text()).toContain("Morning bread");
    expect(text()).toContain("Weekdays at 07:30 (UTC) · pickup window 120 min");
    expect(text()).toContain("paused");
    expect(text()).toContain("The last post failed: template gone");
    await click([...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Pause"))!);
    expect(mocks.rpc).toHaveBeenCalledWith("set_recurring_active", { p_id: "s1", p_active: false });
    await click(button("Resume"));
    expect(mocks.rpc).toHaveBeenCalledWith("set_recurring_active", { p_id: "s2", p_active: true });
    await click(button("Delete Morning bread"));
    expect(mocks.del).toHaveBeenCalled();
    mocks.rpc.mockResolvedValue({ data: 3, error: null });
    await click(button("Run now"));
    expect(mocks.rpc).toHaveBeenCalledWith("run_my_recurring");
    expect(text()).toContain("Posted 3 new occurrences.");
    mocks.rpc.mockResolvedValue({ data: 0, error: null });
    await click(button("Run now"));
    expect(text()).toContain("already posted");
  });

  it("shows a load failure instead of an empty page", async () => {
    mocks.schedules.mockResolvedValue({ data: null, error: { message: "offline" } });
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("offline");
  });
});
