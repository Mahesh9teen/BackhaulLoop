export const WORK_ROLES = [
  { id: "sender", label: "Send deliveries" },
  { id: "driver", label: "Drive (fill my empty return trips)" },
  { id: "both", label: "Both" },
] as const;

export const BUSINESS_TYPES = [
  { id: "bakery", label: "Bakery" },
  { id: "farm", label: "Farm or market garden" },
  { id: "florist", label: "Florist" },
  { id: "coffee_roaster", label: "Coffee roaster" },
  { id: "creamery", label: "Creamery or dairy" },
  { id: "cafe", label: "Café or restaurant" },
  { id: "other", label: "Something else" },
] as const;

export type WorkRole = (typeof WORK_ROLES)[number]["id"];
export type BusinessType = (typeof BUSINESS_TYPES)[number]["id"];

/** Same pattern as the database check, so the form and the server agree on what a valid number is. */
export const E164 = /^\+[1-9][0-9]{7,14}$/;

export type PhoneResult = { ok: true; e164: string } | { ok: false; error: string };

/** Accepts "+1 (503) 555-0100" or "00 44 7700 900123"; requires an international prefix because a local number cannot be texted reliably. */
export function normalizePhone(input: string): PhoneResult {
  let value = input.trim().replace(/[\s().-]/g, "");
  if (value.startsWith("00")) value = `+${value.slice(2)}`;
  if (value === "") return { ok: false, error: "Enter your mobile number." };
  if (!value.startsWith("+")) return { ok: false, error: "Start with your country code, for example +1 for the US or +44 for the UK." };
  if (!/^\+[0-9]+$/.test(value)) return { ok: false, error: "Use digits only after the country code." };
  if (!E164.test(value)) return { ok: false, error: value.length < 9 ? "That number is too short." : "That number doesn't look right; check the country code and length." };
  return { ok: true, e164: value };
}

/** "+15035550100" -> "+•• ••• ••• 0100": enough for the owner to recognise it. Country codes vary in length, so only the last four digits show. */
export function maskPhone(e164: string): string {
  return E164.test(e164) ? `+•• ••• ••• ${e164.slice(-4)}` : "";
}

export interface RegistrationInput {
  fullName: string;
  businessName: string;
  phone: string;
  workRole: string;
  businessType: string;
  city: string;
  terms: boolean;
  /** An existing account already agreed; only a first registration must tick the box. */
  needsTerms: boolean;
}

export type RegistrationErrors = Partial<Record<"fullName" | "businessName" | "phone" | "workRole" | "businessType" | "city" | "terms", string>>;

export interface RegistrationValues {
  fullName: string;
  businessName: string;
  phone: string;
  workRole: WorkRole | "";
  businessType: BusinessType | "";
  city: string;
  terms: boolean;
}

export function validateRegistration(input: RegistrationInput): { ok: true; values: RegistrationValues } | { ok: false; errors: RegistrationErrors } {
  const errors: RegistrationErrors = {};
  const fullName = input.fullName.trim().replace(/\s+/g, " ");
  const businessName = input.businessName.trim().replace(/\s+/g, " ");
  const city = input.city.trim();
  if (fullName.length < 2) errors.fullName = "Enter your full name.";
  else if (fullName.length > 80) errors.fullName = "Keep your name under 80 characters.";
  if (businessName.length < 2) errors.businessName = "Enter your business name.";
  else if (businessName.length > 80) errors.businessName = "Keep the business name under 80 characters.";
  const phone = normalizePhone(input.phone);
  if (!phone.ok) errors.phone = phone.error;
  if (input.workRole !== "" && !WORK_ROLES.some((r) => r.id === input.workRole)) errors.workRole = "Choose one of the options.";
  if (input.businessType !== "" && !BUSINESS_TYPES.some((t) => t.id === input.businessType)) errors.businessType = "Choose one of the options.";
  if (city.length > 80) errors.city = "Keep the city or area under 80 characters.";
  if (input.needsTerms && !input.terms) errors.terms = "Please agree to the terms and privacy notice to continue.";
  if (Object.keys(errors).length > 0 || !phone.ok) return { ok: false, errors };
  return { ok: true, values: { fullName, businessName, phone: phone.e164, workRole: input.workRole as WorkRole | "", businessType: input.businessType as BusinessType | "", city, terms: input.terms } };
}

export interface Contact {
  fullName: string;
  businessName: string;
  phoneE164: string;
  phoneVerified: boolean;
  workRole: string | null;
  businessType: string | null;
  city: string | null;
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);

export function parseContact(row: unknown): Contact | null {
  if (!record(row) || typeof row.full_name !== "string" || typeof row.business_name !== "string" || typeof row.phone_e164 !== "string") return null;
  return { fullName: row.full_name, businessName: row.business_name, phoneE164: row.phone_e164, phoneVerified: typeof row.phone_verified_at === "string",
    workRole: text(row.work_role), businessType: text(row.business_type), city: text(row.city) };
}
