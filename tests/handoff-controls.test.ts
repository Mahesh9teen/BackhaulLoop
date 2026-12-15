import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { HandoffChecks } from "@/components/account/HandoffChecks";

const render = (overrides = {}) => renderToStaticMarkup(createElement(HandoffChecks, {
  id: "synthetic-request", driver: true, loadingRequired: true, loadingChecked: false,
  codeRequired: true, evidenceSaved: false, onChanged: async () => {}, ...overrides,
}));
it("shows required driver declarations but not recipient completion before evidence", () => {
  const html = render();
  expect(html).toContain("Record loading check");
  expect(html.match(/type="checkbox"/g)).toHaveLength(3);
  expect(html).not.toContain("Code provided by recipient");
  expect(html).not.toContain("Issue / replace recipient code");
});
it("shows awaiting-code state, not delivered or ledger success, after delivery evidence", () => {
  const html = render({ evidenceSaved: true, loadingChecked: true });
  expect(html).toContain("Awaiting recipient code; not delivered and no ledger credit yet");
  expect(html).toContain("Code provided by recipient");
  expect(html).not.toContain("Record loading check");
});
it("allows only the sender to issue a code and explains the driver loading gate", () => {
  const html = render({ driver: false, evidenceSaved: true });
  expect(html).toContain("Issue / replace recipient code");
  expect(html).toContain("The driver must record the loading checklist");
  expect(html).not.toContain("Code provided by recipient");
});
it("does not introduce recipient-code controls into a legacy workflow", () => {
  const html = render({ codeRequired: false, loadingRequired: false, evidenceSaved: true });
  expect(html).not.toContain("recipient");
  expect(html).not.toContain("Record loading check");
});
