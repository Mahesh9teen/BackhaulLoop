// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CargoCopilot } from "@/components/account/CargoCopilot";
import { PhotoAiCheck } from "@/components/account/PhotoAiCheck";
import type { CargoAdvice } from "@/lib/aiCargo";

const mocks = vi.hoisted(() => ({ authedJson: vi.fn() }));
vi.mock("@/lib/session", () => ({ authedJson: mocks.authedJson }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const advice: CargoAdvice = {
  label: "Fresh bread", profile: [0, 0.2, 0.2, 0.2, 0.1, 0.3, 0.2, 0.3], handlingNote: "Keep dry.", concerns: ["Check seals"],
  confidence: "high", source: "model", closestPreset: "Bakery", raisedByGuardrails: ["Needs chilling"],
};
let host: HTMLDivElement; let root: Root;
beforeEach(() => { mocks.authedJson.mockReset(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const render = (node: Parameters<Root["render"]>[0]) => act(async () => root.render(node));
const click = (label: string) => act(async () => { [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(label))!.click(); });
const type = (value: string) => act(async () => {
  const area = host.querySelector("textarea")!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, value);
  area.dispatchEvent(new Event("input", { bubbles: true }));
});

it("asks for traits only once there is a description, shows them, and applies them only on request", async () => {
  const onApply = vi.fn();
  await render(createElement(CargoCopilot, { applied: null, onApply, onRevert: vi.fn() }));
  expect([...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Suggest"))!.disabled).toBe(true);
  mocks.authedJson.mockResolvedValue({ advice, aiEnabled: true, note: "A note" });
  await type("fresh sourdough");
  await click("Suggest traits");
  expect(mocks.authedJson).toHaveBeenCalledWith("/api/ai-cargo", { method: "POST", body: JSON.stringify({ mode: "describe", text: "fresh sourdough" }) });
  expect(host.textContent).toContain("AI suggestion");
  expect(host.textContent).toContain("Raised for safety");
  expect(host.textContent).toContain("Handling note: Keep dry.");
  expect(host.querySelectorAll("meter")).toHaveLength(8);
  expect(onApply).not.toHaveBeenCalled();
  await click("Use these traits");
  expect(onApply).toHaveBeenCalledWith(advice);
});

it("shows failures, and lets the user go back to the preset once advice is applied", async () => {
  const onRevert = vi.fn();
  mocks.authedJson.mockRejectedValue(new Error("nope"));
  await render(createElement(CargoCopilot, { applied: advice, onApply: vi.fn(), onRevert }));
  await type("fresh sourdough");
  await click("Suggest traits");
  expect(host.querySelector("[role=alert]")).not.toBeNull();
  expect(host.textContent).toContain("AI-suggested");
  await click("Use the preset instead");
  expect(onRevert).toHaveBeenCalled();
});

const verdict = { goodsVisible: "yes", matchesDeclared: "yes", packaging: "sealed", imageQuality: "good", peopleOrFaces: false, personalDataVisible: false, concerns: [], summary: "Sealed crates." };

it("checks a photo only when asked, and shows the advisory result with its caveat", async () => {
  mocks.authedJson.mockResolvedValue({ verdict, cached: false, saved: false, modelId: "m1" });
  await render(createElement(PhotoAiCheck, { requestId: "r1", stage: "pickup" }));
  expect(mocks.authedJson).not.toHaveBeenCalled();
  await click("Check this photo");
  expect(mocks.authedJson).toHaveBeenCalledWith("/api/ai-cargo", { method: "POST", body: JSON.stringify({ mode: "photo", requestId: "r1", stage: "pickup" }) });
  expect(host.textContent).toContain("Sealed crates.");
  expect(host.textContent).toContain("new result");
  expect(host.textContent).toContain("could not be saved");
  expect(host.textContent).toContain("not an inspection");
});

it("raises a concern when people or personal data are visible, and reports errors", async () => {
  mocks.authedJson.mockResolvedValueOnce({ verdict: { ...verdict, peopleOrFaces: true, concerns: ["Face visible"] }, cached: true });
  await render(createElement(PhotoAiCheck, { requestId: "r1", stage: "delivery" }));
  await click("Check this photo");
  expect(host.textContent).toContain("saved result");
  expect(host.textContent).toContain("Face visible");
  await act(async () => root.unmount());
  root = createRoot(host);
  mocks.authedJson.mockRejectedValueOnce(new Error("quota"));
  await render(createElement(PhotoAiCheck, { requestId: "r1", stage: "delivery" }));
  await click("Check this photo");
  expect(host.querySelector("[role=alert]")).not.toBeNull();
});
