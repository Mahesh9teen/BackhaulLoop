import { describe, expect, it, vi } from "vitest";
import { generateCode, isCompleteCode, sanitizeCode, secondsLeft, sendErrorMessage, smsMessage, verifyMessage } from "@/lib/otp";
import { handlePhoneSend, type PhoneSendDeps } from "@/lib/phoneSend";
import { E164, maskPhone, normalizePhone, parseContact, validateRegistration, type RegistrationInput } from "@/lib/registration";

describe("normalizePhone", () => {
  it("strips punctuation and accepts a leading 00 as +", () => {
    expect(normalizePhone("+1 (503) 555-0100")).toEqual({ ok: true, e164: "+15035550100" });
    expect(normalizePhone(" 00 44 7700 900123 ")).toEqual({ ok: true, e164: "+447700900123" });
    expect(normalizePhone("+91-98765-43210")).toEqual({ ok: true, e164: "+919876543210" });
  });

  it("explains each way a number can be wrong", () => {
    expect(normalizePhone("   ")).toMatchObject({ ok: false, error: "Enter your mobile number." });
    expect(normalizePhone("5035550100")).toMatchObject({ ok: false, error: expect.stringContaining("country code") });
    expect(normalizePhone("+1503abc0100")).toMatchObject({ ok: false, error: expect.stringContaining("digits only") });
    expect(normalizePhone("+123")).toMatchObject({ ok: false, error: "That number is too short." });
    expect(normalizePhone("+0123456789")).toMatchObject({ ok: false });
    expect(normalizePhone("+1234567890123456")).toMatchObject({ ok: false, error: expect.stringContaining("country code") });
  });

  it("agrees with the database pattern", () => {
    for (const ok of ["+15035550100", "+447700900123", "+12345678"]) expect(E164.test(ok)).toBe(true);
    for (const bad of ["15035550100", "+05035550100", "+1234567", "+1 503 555 0100"]) expect(E164.test(bad)).toBe(false);
  });

  it("masks all but the last four digits", () => {
    expect(maskPhone("+15035550100")).toBe("+•• ••• ••• 0100");
    expect(maskPhone("+447700900123")).toBe("+•• ••• ••• 0123");
    expect(maskPhone("not a number")).toBe("");
  });
});

describe("validateRegistration", () => {
  const good: RegistrationInput = { fullName: "  Alice   Baker ", businessName: "Hearth Bakery", phone: "+1 503 555 0100", workRole: "both", businessType: "bakery", city: " Portland ", terms: true, needsTerms: true };

  it("cleans values and returns an E.164 number", () => {
    expect(validateRegistration(good)).toEqual({ ok: true, values: { fullName: "Alice Baker", businessName: "Hearth Bakery", phone: "+15035550100", workRole: "both", businessType: "bakery", city: "Portland", terms: true } });
  });

  it("allows the optional fields to stay empty", () => {
    const result = validateRegistration({ ...good, workRole: "", businessType: "", city: "" });
    expect(result.ok && result.values).toMatchObject({ workRole: "", businessType: "", city: "" });
  });

  it("reports every problem at once", () => {
    const result = validateRegistration({ fullName: "A", businessName: "", phone: "555", workRole: "pilot", businessType: "bank", city: "x".repeat(81), terms: false, needsTerms: true });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(["businessName", "businessType", "city", "fullName", "phone", "terms", "workRole"]);
  });

  it("only demands the terms box on a first registration", () => {
    expect(validateRegistration({ ...good, terms: false, needsTerms: false }).ok).toBe(true);
    expect(validateRegistration({ ...good, terms: false, needsTerms: true }).ok).toBe(false);
  });

  it("caps name lengths at the database limits", () => {
    const long = validateRegistration({ ...good, fullName: "n".repeat(81), businessName: "b".repeat(81) });
    expect(long.ok).toBe(false);
  });
});

describe("parseContact", () => {
  it("reads a row and treats a verified timestamp as verified", () => {
    const row = { full_name: "Alice", business_name: "Hearth", phone_e164: "+15035550100", phone_verified_at: "2026-12-23T10:00:00Z", work_role: "both", business_type: "", city: null };
    expect(parseContact(row)).toEqual({ fullName: "Alice", businessName: "Hearth", phoneE164: "+15035550100", phoneVerified: true, workRole: "both", businessType: null, city: null });
    expect(parseContact({ ...row, phone_verified_at: null })!.phoneVerified).toBe(false);
  });

  it("rejects anything that is not a full row", () => {
    for (const bad of [null, [], "x", { full_name: "A" }, { full_name: 1, business_name: "B", phone_e164: "+1" }]) expect(parseContact(bad)).toBeNull();
  });
});

describe("otp helpers", () => {
  it("keeps only the first six digits of whatever was typed or pasted", () => {
    expect(sanitizeCode("12 34-56")).toBe("123456");
    expect(sanitizeCode("1234567890")).toBe("123456");
    expect(sanitizeCode("ab")).toBe("");
    expect(isCompleteCode("123 456")).toBe(true);
    expect(isCompleteCode("12345")).toBe(false);
  });

  it("generates zero-padded six-digit codes from the injected random source", () => {
    expect(generateCode(() => 42)).toBe("000042");
    expect(generateCode(() => 999999)).toBe("999999");
    const seen: Array<[number, number]> = [];
    generateCode((min, max) => { seen.push([min, max]); return 0; });
    expect(seen).toEqual([[0, 1_000_000]]);
  });

  it("writes a text that says what it is, how long it lasts, and not to share it", () => {
    const text = smsMessage("123456");
    expect(text).toContain("123456");
    expect(text).toContain("10 minutes");
    expect(text).toMatch(/never share/i);
    expect(text.length).toBeLessThanOrEqual(160);
  });

  it("counts the resend wait down from the server's figure and never below zero", () => {
    expect(secondsLeft(30, 1000, 1000)).toBe(30);
    expect(secondsLeft(30, 1000, 11_500)).toBe(20);
    expect(secondsLeft(30, 1000, 99_000)).toBe(0);
  });

  it("explains verification and send failures in plain words", () => {
    expect(verifyMessage({ error: "invalid_code", attempts_left: 3 })).toBe("That code isn't right. 3 tries left.");
    expect(verifyMessage({ error: "invalid_code", attempts_left: 1 })).toContain("1 try left");
    expect(verifyMessage({ error: "expired" })).toContain("expired");
    expect(verifyMessage({ error: "too_many_attempts" })).toContain("Too many");
    expect(verifyMessage({ error: "weird" })).toContain("didn't work");
    expect(sendErrorMessage("sms_unavailable")).toContain("aren't available");
    expect(sendErrorMessage("otp_rate_limited")).toContain("Wait");
    expect(sendErrorMessage(undefined)).toContain("couldn't send");
  });
});

describe("handlePhoneSend", () => {
  const token = "aaa.bbb.ccc";
  const request = (authorization: string | null = `Bearer ${token}`) => new Request("http://x/api/phone/send", { method: "POST", headers: authorization ? { authorization } : {} });
  const deps = (over: Partial<PhoneSendDeps> = {}): PhoneSendDeps => ({
    smsEnabled: () => true, allow: () => true, clientKey: () => "1.2.3.4", randomInt: () => 482913,
    target: vi.fn(async () => ({ data: { user_id: "u1", phone_e164: "+15035550100", verified: false, retry_after_seconds: 0 }, error: null })),
    issue: vi.fn(async () => ({ data: {}, error: null })),
    send: vi.fn(async () => undefined), log: vi.fn(), ...over,
  });

  it("issues a code for the caller's own number, texts it, and returns neither the code nor the full number", async () => {
    const d = deps();
    const response = await handlePhoneSend(request(), d);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toEqual({ ok: true, phone: "+•• ••• ••• 0100", retryAfterSeconds: 30, expiresInMinutes: 10 });
    expect(JSON.stringify(body)).not.toContain("482913");
    expect(d.issue).toHaveBeenCalledWith("u1", "482913");
    expect(d.send).toHaveBeenCalledWith("+15035550100", expect.stringContaining("482913"));
    expect(d.target).toHaveBeenCalledWith(token);
  });

  it("ignores any number or code in the request: it only ever uses the stored number", async () => {
    const d = deps();
    const evil = new Request("http://x/api/phone/send?phone=%2B19998887777", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ phone: "+19998887777", code: "000000" }) });
    await handlePhoneSend(evil, d);
    expect(d.send).toHaveBeenCalledWith("+15035550100", expect.any(String));
    expect(d.send).not.toHaveBeenCalledWith("+19998887777", expect.anything());
  });

  it("refuses without a bearer token, with a malformed one, and over the per-client limit", async () => {
    expect((await handlePhoneSend(request(null), deps())).status).toBe(401);
    expect((await handlePhoneSend(request("Bearer nope"), deps())).status).toBe(401);
    const limited = await handlePhoneSend(request(), deps({ allow: () => false }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("60");
  });

  it("says SMS is unavailable, before touching the database, when it is not switched on", async () => {
    const d = deps({ smsEnabled: () => false });
    const response = await handlePhoneSend(request(), d);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "sms_unavailable" });
    expect(d.target).not.toHaveBeenCalled();
    expect(d.send).not.toHaveBeenCalled();
  });

  it("maps a rejected token, missing contact details and an already verified number", async () => {
    expect((await handlePhoneSend(request(), deps({ target: async () => ({ data: null, error: { message: "JWT expired" } }) }))).status).toBe(401);
    expect((await handlePhoneSend(request(), deps({ target: async () => { throw new Error("network"); } }))).status).toBe(401);
    expect((await handlePhoneSend(request(), deps({ target: async () => ({ data: null, error: { message: "contact_required" } }) }))).status).toBe(409);
    expect((await handlePhoneSend(request(), deps({ target: async () => ({ data: { user_id: "u1" } }) }))).status).toBe(409);
    const done = await handlePhoneSend(request(), deps({ target: async () => ({ data: { user_id: "u1", phone_e164: "+15035550100", verified: true } }) }));
    expect(done.status).toBe(409);
    expect(await done.json()).toEqual({ error: "already_verified" });
  });

  it("honours the resend wait and the server's own rate limit without texting", async () => {
    const waiting = deps({ target: async () => ({ data: { user_id: "u1", phone_e164: "+15035550100", verified: false, retry_after_seconds: 17 } }) });
    const response = await handlePhoneSend(request(), waiting);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("17");
    expect(waiting.issue).not.toHaveBeenCalled();
    const limited = deps({ issue: async () => ({ error: { message: "otp_rate_limited" } }) });
    expect((await handlePhoneSend(request(), limited)).status).toBe(429);
    expect(limited.send).not.toHaveBeenCalled();
  });

  it("fails closed: no text when the code could not be stored, and a clear error when the carrier call fails", async () => {
    const broken = deps({ issue: async () => ({ error: { message: "boom" } }) });
    expect((await handlePhoneSend(request(), broken)).status).toBe(502);
    expect(broken.send).not.toHaveBeenCalled();
    const thrown = deps({ issue: async () => { throw new Error("down"); } });
    expect((await handlePhoneSend(request(), thrown)).status).toBe(502);
    expect((await handlePhoneSend(request(), deps({ issue: async () => ({ error: { message: "already_verified" } }) }))).status).toBe(409);

    const noCarrier = deps({ send: async () => { throw Object.assign(new Error("+15035550100 is blocked"), { name: "AuthorizationErrorException" }); } });
    const response = await handlePhoneSend(request(), noCarrier);
    expect(response.status).toBe(502);
    expect(noCarrier.log).toHaveBeenCalledWith("SMS send failed: AuthorizationErrorException");
    expect(JSON.stringify(vi.mocked(noCarrier.log!).mock.calls)).not.toContain("+1503");
  });
});
