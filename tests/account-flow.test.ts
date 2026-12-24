// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthForm, codeErrorMessage } from "@/components/account/AuthForm";
import { ContactCard, ContactNudge } from "@/components/account/ContactCard";
import { PhoneVerify } from "@/components/account/PhoneVerify";

const mocks = vi.hoisted(() => ({
  sendMail: vi.fn(), sendOtp: vi.fn(), signInOtp: vi.fn(), signInEmail: vi.fn(), contactRow: vi.fn(), rpc: vi.fn(), toast: vi.fn(), bump: vi.fn(),
  account: { user: { id: "u1", email: "me@bakery.com" } as { id: string; email: string } | null, contact: null as null | Record<string, unknown>, ready: true, configured: true },
}));
vi.mock("@/lib/backend", () => ({
  backend: () => ({
    auth: { emailOtp: { sendVerificationOtp: mocks.sendOtp }, signIn: { emailOtp: mocks.signInOtp, email: mocks.signInEmail } },
    from: () => ({ select: () => ({ maybeSingle: async () => mocks.contactRow() }) }),
    rpc: mocks.rpc,
  }),
}));
vi.mock("@/lib/session", () => ({ accessToken: async () => "aaa.bbb.ccc" }));
vi.mock("@/lib/accountMail", () => ({ sendAccountEmail: mocks.sendMail }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/components/shell/AccountProvider", () => ({ useAccount: () => ({ ...mocks.account, bump: mocks.bump }) }));

let root: Root, container: HTMLDivElement;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const render = async (node: Parameters<Root["render"]>[0]) => { await act(async () => root.render(node)); for (let i = 0; i < 4; i++) await flush(); };
const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector<T>(sel)!;
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label))!;
const type = async (el: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const submit = async (form: Element) => { await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }); for (let i = 0; i < 4; i++) await flush(); };
const click = async (el: Element) => { await act(async () => (el as HTMLElement).click()); for (let i = 0; i < 4; i++) await flush(); };
const alertText = () => container.querySelector('[role="alert"]')?.textContent ?? "";

const row = (over: Record<string, unknown> = {}) => ({ full_name: "Alice Baker", business_name: "Hearth", phone_e164: "+15035550100", phone_verified_at: null, work_role: "both", business_type: "bakery", city: "Portland", ...over });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const m of [mocks.sendMail, mocks.sendOtp, mocks.signInOtp, mocks.signInEmail, mocks.contactRow, mocks.rpc, mocks.toast, mocks.bump]) m.mockReset();
  mocks.sendOtp.mockResolvedValue({ data: {}, error: null });
  mocks.signInOtp.mockResolvedValue({ data: { session: {} }, error: null });
  mocks.signInEmail.mockResolvedValue({ data: { session: {} }, error: null });
  mocks.contactRow.mockResolvedValue({ data: null, error: null });
  mocks.rpc.mockResolvedValue({ data: { phone_verified: false, phone_e164: "+15035550100" }, error: null });
  Object.assign(mocks.account, { user: { id: "u1", email: "me@bakery.com" }, contact: null, ready: true, configured: true });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const fillDetails = async (over: { phone?: string; terms?: boolean } = {}) => {
  await type(q<HTMLInputElement>("#fullName"), "Alice Baker");
  await type(q<HTMLInputElement>("#businessName"), "Hearth Bakery");
  await type(q<HTMLInputElement>("#phone"), over.phone ?? "+1 (503) 555-0100");
  q<HTMLSelectElement>("#businessType").value = "bakery";
  q<HTMLSelectElement>("#workRole").value = "both";
  await type(q<HTMLInputElement>("#city"), "Portland");
  if (over.terms !== false) q<HTMLInputElement>('input[name="terms"]').checked = true;
};
const toDetailsStep = async (onDone = vi.fn()) => {
  await render(createElement(AuthForm, { onDone }));
  await type(q<HTMLInputElement>("#email"), "me@bakery.com");
  await submit(q("form"));
  await type(q<HTMLInputElement>("#email-code"), "482913");
  await submit(q("form"));
  return onDone;
};

describe("sign-up and sign-in by emailed code", () => {
  it("emails a code, verifies it, collects details, then offers the phone step and finishes", async () => {
    const onDone = vi.fn();
    await render(createElement(AuthForm, { onDone }));
    expect(text()).toContain("Sign in or create your account");
    expect(container.querySelector('input[type="password"]')).toBeNull();

    await type(q<HTMLInputElement>("#email"), "  me@bakery.com ");
    await submit(q("form"));
    expect(mocks.sendOtp).toHaveBeenCalledWith({ email: "me@bakery.com" });
    expect(text()).toContain("Check your email");
    expect(text()).toContain("me@bakery.com");
    expect(button("Resend in").disabled).toBe(true);

    await type(q<HTMLInputElement>("#email-code"), "482 913");
    expect(q<HTMLInputElement>("#email-code").value).toBe("482913");
    await submit(q("form"));
    expect(mocks.signInOtp).toHaveBeenCalledWith({ email: "me@bakery.com", otp: "482913" });
    expect(text()).toContain("Tell us about your business");
    expect(text()).toContain("Step 2 of 3");
    expect(onDone).not.toHaveBeenCalled();

    await fillDetails();
    await submit(q('form[aria-label="Your details"]'));
    expect(mocks.rpc).toHaveBeenCalledWith("save_contact", { p_full_name: "Alice Baker", p_business_name: "Hearth Bakery", p_phone: "+15035550100", p_work_role: "both", p_business_type: "bakery", p_city: "Portland", p_terms: true });
    expect(mocks.sendMail.mock.calls).toEqual([["welcome"]]);
    expect(text()).toContain("Confirm your mobile number");
    expect(text()).toContain("Step 3 of 3");
    expect(text()).toContain("+•• ••• ••• 0100");

    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 503, json: async () => ({ error: "sms_unavailable" }) })));
    await click(button("Text me a code"));
    expect(text()).toContain("stays unverified");
    await click(button("Continue"));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("finishes a returning account straight away, with no details step", async () => {
    mocks.contactRow.mockResolvedValue({ data: row(), error: null });
    const onDone = await toDetailsStep();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain("Tell us about your business");
    expect(mocks.sendMail.mock.calls).toEqual([["signin"]]);
  });

  it("sends no sign-in notice until the details are saved, and none when saving fails", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "terms_required" } });
    await toDetailsStep();
    expect(mocks.sendMail).not.toHaveBeenCalled();
    await fillDetails();
    await submit(q('form[aria-label="Your details"]'));
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });

  it("sends an account with no saved details to the details step, even after a password sign-in", async () => {
    await render(createElement(AuthForm, { onDone: vi.fn() }));
    await click(button("Use your password"));
    await type(q<HTMLInputElement>("#email"), "old@bakery.com");
    await type(q<HTMLInputElement>("#password"), "correct horse 1");
    await submit(q("form"));
    expect(mocks.signInEmail).toHaveBeenCalledWith({ email: "old@bakery.com", password: "correct horse 1" });
    expect(mocks.sendOtp).not.toHaveBeenCalled();
    expect(text()).toContain("Tell us about your business");
  });

  it("skips the phone step when the saved number is already verified", async () => {
    mocks.rpc.mockResolvedValue({ data: { phone_verified: true, phone_e164: "+15035550100" }, error: null });
    const onDone = await toDetailsStep();
    await fillDetails();
    await submit(q('form[aria-label="Your details"]'));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("shows readable messages when the code cannot be sent, is wrong, or the sign-up is rate limited", async () => {
    mocks.sendOtp.mockResolvedValueOnce({ data: null, error: { status: 429, code: "over_request_rate_limit" } });
    await render(createElement(AuthForm, { onDone: vi.fn() }));
    await type(q<HTMLInputElement>("#email"), "me@bakery.com");
    await submit(q("form"));
    expect(alertText()).toContain("Too many tries");

    await submit(q("form"));
    mocks.signInOtp.mockResolvedValueOnce({ data: null, error: { code: "INVALID_OTP" } });
    await type(q<HTMLInputElement>("#email-code"), "000000");
    await submit(q("form"));
    expect(alertText()).toContain("isn't right, or it has expired");
    expect(text()).not.toContain("Tell us about your business");
  });

  it("will not submit an incomplete code, and lets the person go back or resend", async () => {
    await toDetailsStep().catch(() => undefined);
    // back at the details step here; start again for the code-step controls
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(createElement(AuthForm, { onDone: vi.fn() }));
    await type(q<HTMLInputElement>("#email"), "me@bakery.com");
    await submit(q("form"));
    expect(button("Verify and continue").disabled).toBe(true);
    await click(button("Use a different email"));
    expect(text()).toContain("Sign in or create your account");
    expect(q<HTMLInputElement>("#email").value).toBe("me@bakery.com");
  });

  it("maps backend codes to plain messages", () => {
    expect(codeErrorMessage({ code: "OTP_EXPIRED" })).toContain("expired");
    expect(codeErrorMessage({ code: "TOO_MANY_ATTEMPTS" })).toContain("Too many wrong");
    expect(codeErrorMessage({ status: 429 })).toContain("Too many tries");
    expect(codeErrorMessage({ message: "boom" })).toBe("boom");
  });
});

describe("registration details validation", () => {
  it("shows every problem next to its field and saves nothing", async () => {
    await toDetailsStep();
    await type(q<HTMLInputElement>("#fullName"), "A");
    await type(q<HTMLInputElement>("#phone"), "5035550100");
    await submit(q('form[aria-label="Your details"]'));
    expect(text()).toContain("Enter your full name.");
    expect(text()).toContain("Enter your business name.");
    expect(text()).toContain("country code");
    expect(text()).toContain("agree to the terms");
    expect(q("#phone").getAttribute("aria-invalid")).toBe("true");
    expect(q("#phone").getAttribute("aria-describedby")).toBe("phone-error");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("explains a database refusal instead of a raw code", async () => {
    await toDetailsStep();
    await fillDetails();
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "invalid_phone" } });
    await submit(q('form[aria-label="Your details"]'));
    expect(alertText()).toBe("That mobile number isn't valid.");
    expect(text()).toContain("Step 2 of 3");
  });

  it("links to the terms and privacy notice and says who can see the details", async () => {
    await toDetailsStep();
    expect(q<HTMLAnchorElement>('a[href="/privacy"]').target).toBe("_blank");
    expect(text()).toContain("Only you can see these details");
  });
});

describe("PhoneVerify", () => {
  const ok = (body: unknown = { ok: true, retryAfterSeconds: 30 }) => vi.fn(async () => ({ ok: true, status: 200, json: async () => body }));
  const renderVerify = async (onVerified = vi.fn(), onSkip?: () => void) => { await render(createElement(PhoneVerify, { phoneE164: "+15035550100", onVerified, onSkip })); return onVerified; };

  it("sends a code with the caller's token, then verifies it", async () => {
    const fetchMock = ok();
    vi.stubGlobal("fetch", fetchMock);
    const onVerified = await renderVerify();
    await click(button("Text me a code"));
    expect(fetchMock).toHaveBeenCalledWith("/api/phone/send", expect.objectContaining({ method: "POST", headers: { authorization: "Bearer aaa.bbb.ccc" } }));
    expect(text()).toContain("Resend in");
    expect(button("Verify number").disabled).toBe(true);

    mocks.rpc.mockResolvedValueOnce({ data: { ok: true }, error: null });
    await type(q<HTMLInputElement>("#phone-code"), "48 29 13");
    await submit(q("form"));
    expect(mocks.rpc).toHaveBeenCalledWith("verify_phone_otp", { p_code: "482913" });
    expect(onVerified).toHaveBeenCalledTimes(1);
  });

  it("tells the person how many tries are left, and asks for a new code after lockout or expiry", async () => {
    vi.stubGlobal("fetch", ok());
    await renderVerify();
    await click(button("Text me a code"));
    await type(q<HTMLInputElement>("#phone-code"), "111111");
    mocks.rpc.mockResolvedValueOnce({ data: { ok: false, error: "invalid_code", attempts_left: 3 }, error: null });
    await submit(q("form"));
    expect(alertText()).toBe("That code isn't right. 3 tries left.");
    expect(q("#phone-code")).not.toBeNull();

    mocks.rpc.mockResolvedValueOnce({ data: { ok: false, error: "too_many_attempts" }, error: null });
    await submit(q("form"));
    expect(alertText()).toContain("Too many wrong tries");
    expect(container.querySelector("#phone-code")).toBeNull();
    expect(button("Text me a code")).toBeTruthy();
  });

  it("handles a number that is already verified, a server rate limit and a send failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 409, json: async () => ({ error: "already_verified" }) })));
    const onVerified = await renderVerify();
    await click(button("Text me a code"));
    expect(onVerified).toHaveBeenCalledTimes(1);

    await act(async () => root.unmount()); root = createRoot(container);
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 429, json: async () => ({ error: "otp_rate_limited", retryAfterSeconds: 25 }) })));
    await renderVerify();
    await click(button("Text me a code"));
    expect(alertText()).toContain("Too many codes");
    expect(button("Text me a code").disabled).toBe(true);

    await act(async () => root.unmount()); root = createRoot(container);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await renderVerify();
    await click(button("Text me a code"));
    expect(alertText()).toContain("couldn't send");
  });

  it("says plainly when texting is not switched on, offers no resend, and lets the person continue", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 503, json: async () => ({ error: "sms_unavailable" }) })));
    const onSkip = vi.fn();
    await renderVerify(vi.fn(), onSkip);
    await click(button("Text me a code"));
    expect(text()).toContain("aren't switched on");
    expect(container.textContent).not.toContain("Resend");
    await click(button("Continue"));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});

describe("ContactCard and ContactNudge", () => {
  it("asks an account with no details to finish registration, and refreshes after saving", async () => {
    await render(createElement(ContactCard));
    expect(text()).toContain("Finish your registration");
    await fillDetails();
    await submit(q('form[aria-label="Your details"]'));
    expect(mocks.bump).toHaveBeenCalledTimes(1);
  });

  it("shows details with the number masked and unverified, and offers verification", async () => {
    mocks.account.contact = { fullName: "Alice Baker", businessName: "Hearth", phoneE164: "+15035550100", phoneVerified: false, workRole: "both", businessType: "bakery", city: "Portland" };
    await render(createElement(ContactCard));
    expect(text()).toContain("Alice Baker");
    expect(text()).toContain("+•• ••• ••• 0100");
    expect(text()).not.toContain("5035550100");
    expect(text()).toContain("Not verified");
    expect(text()).toContain("Bakery");
    await click(button("Verify my number"));
    expect(text()).toContain("Verify +•• ••• ••• 0100");
  });

  it("shows a verified badge, and moves to verification only when an edit changed the number", async () => {
    mocks.account.contact = { fullName: "Alice Baker", businessName: "Hearth", phoneE164: "+15035550100", phoneVerified: true, workRole: null, businessType: null, city: null };
    await render(createElement(ContactCard));
    expect(text()).toContain("Number verified");
    expect(container.textContent).not.toContain("Verify my number");
    await click(button("Edit"));
    await type(q<HTMLInputElement>("#phone"), "+44 7700 900123");
    mocks.rpc.mockResolvedValueOnce({ data: { phone_verified: false, phone_e164: "+447700900123" }, error: null });
    await submit(q('form[aria-label="Your details"]'));
    expect(text()).toContain("Verify +•• ••• ••• 0123");
    expect(container.querySelector('input[name="terms"]')).toBeNull();
  });

  it("renders nothing for a signed-out visitor, and the nudge appears only for a signed-in account with no details", async () => {
    mocks.account.user = null;
    await render(createElement(ContactCard));
    expect(text()).toBe("");
    await render(createElement(ContactNudge));
    expect(container.querySelector('[data-testid="contact-nudge"]')).toBeNull();
    mocks.account.user = { id: "u1", email: "x@y.com" };
    await render(createElement(ContactNudge));
    expect(container.querySelector('[data-testid="contact-nudge"] a')!.getAttribute("href")).toBe("/dashboard/fleet");
    mocks.account.contact = { fullName: "A B" };
    await render(createElement(ContactNudge));
    expect(container.querySelector('[data-testid="contact-nudge"]')).toBeNull();
  });
});
