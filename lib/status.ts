export type ServiceState = "operational" | "fallback" | "down" | "not_configured";
/** How the state was established: a live request now, a configuration check, or a fixed schedule the app cannot observe. */
export type CheckKind = "live" | "config" | "schedule";
export type ServiceId = "database" | "storage" | "translation" | "ai" | "sms" | "email" | "nightly";

export interface ServiceStatus {
  id: ServiceId;
  label: string;
  state: ServiceState;
  check: CheckKind;
  /** What it means for the user, in plain words. */
  detail: string;
  latencyMs: number | null;
}

export interface StatusReport {
  checkedAt: string;
  overall: "operational" | "degraded" | "down";
  services: ServiceStatus[];
}

export const STATE_LABEL: Record<ServiceState, string> = {
  operational: "Working",
  fallback: "Using fallback",
  down: "Down",
  not_configured: "Not set up",
};

export const CHECK_LABEL: Record<CheckKind, string> = {
  live: "Checked just now",
  config: "Configuration check only",
  schedule: "Scheduled; run history not visible here",
};

/** The database is the one service the app cannot work without; anything else being down degrades it. A fallback is a working state. */
export function overallState(services: readonly ServiceStatus[]): StatusReport["overall"] {
  if (services.some((s) => s.id === "database" && s.state === "down")) return "down";
  return services.some((s) => s.state === "down") ? "degraded" : "operational";
}

export interface StatusProbes {
  now: () => number;
  backendConfigured: () => boolean;
  probeDatabase: () => Promise<{ ok: boolean; status: string }>;
  storageConfigured: () => boolean;
  /** ok = Amazon Translate answered; otherwise the offline phrasebook is covering, with the error class when known. */
  probeTranslate: () => Promise<{ ok: boolean; reason?: string }>;
  aiConfigured: () => boolean;
  smsConfigured: () => boolean;
  mailConfigured: () => boolean;
}

const elapsed = (start: number, now: () => number) => Math.max(0, Math.round(now() - start));

export async function buildStatusReport(probes: StatusProbes): Promise<StatusReport> {
  const services: ServiceStatus[] = [];

  if (!probes.backendConfigured()) {
    services.push({ id: "database", label: "Database and sign-in (Amplify backend)", state: "not_configured", check: "config", latencyMs: null,
      detail: "No backend is attached to this build. The zero-login simulator still works." });
  } else {
    const started = probes.now();
    try {
      const result = await probes.probeDatabase();
      services.push({ id: "database", label: "Database and sign-in (Amplify backend)", state: result.ok ? "operational" : "down", check: "live", latencyMs: elapsed(started, probes.now),
        detail: result.ok ? "PostgreSQL answered a real query." : `The backend answered ${result.status}. Sign-in and live data may fail; the simulator still works.` });
    } catch {
      services.push({ id: "database", label: "Database and sign-in (Amplify backend)", state: "down", check: "live", latencyMs: null,
        detail: "The backend did not answer in time. Sign-in and live data may fail; the simulator still works." });
    }
  }

  services.push(probes.storageConfigured()
    ? { id: "storage", label: "Photo storage (Amazon S3)", state: "operational", check: "config", latencyMs: null,
      detail: "A private bucket is configured for handoff photos. Reachability is checked when a photo is uploaded." }
    : { id: "storage", label: "Photo storage (Amazon S3)", state: "not_configured", check: "config", latencyMs: null,
      detail: "No bucket is configured, so photo upload is unavailable. Everything else works." });

  const started = probes.now();
  const unanswered = (reason: string | undefined, latencyMs: number | null): ServiceStatus => ({
    id: "translation", label: "Handling-note translation (Amazon Translate)", state: "fallback", check: "live", latencyMs,
    detail: `Amazon Translate did not answer${reason && /^[A-Za-z0-9]{1,60}$/.test(reason) ? ` (${reason})` : ""}, so drivers get the built-in phrasebook. Nothing breaks.`,
  });
  try {
    const cloud = await probes.probeTranslate();
    services.push(cloud.ok
      ? { id: "translation", label: "Handling-note translation (Amazon Translate)", state: "operational", check: "live", latencyMs: elapsed(started, probes.now),
        detail: "Amazon Translate answered a test request." }
      : unanswered(cloud.reason, elapsed(started, probes.now)));
  } catch {
    services.push(unanswered(undefined, null));
  }

  services.push(probes.aiConfigured()
    ? { id: "ai", label: "Cargo and photo advice (Amazon Bedrock)", state: "operational", check: "config", latencyMs: null,
      detail: "A model is configured. Advice is optional and runs only after a click." }
    : { id: "ai", label: "Cargo and photo advice (Amazon Bedrock)", state: "fallback", check: "config", latencyMs: null,
      detail: "No model is configured, so cargo advice uses built-in rules and photo checks are off." });

  services.push(probes.smsConfigured()
    ? { id: "sms", label: "Mobile-number codes (Amazon SNS)", state: "operational", check: "config", latencyMs: null,
      detail: "Text-message codes are switched on. Whether a given number can receive them is known only when a code is sent." }
    : { id: "sms", label: "Mobile-number codes (Amazon SNS)", state: "fallback", check: "config", latencyMs: null,
      detail: "Text-message codes are not switched on, so numbers are saved but stay unverified. Email codes are unaffected." });

  services.push(probes.mailConfigured()
    ? { id: "email", label: "Welcome and sign-in emails (Amazon SES)", state: "operational", check: "config", latencyMs: null,
      detail: "A sender address is configured. Delivery depends on the sender and recipient being allowed by SES (a new account can only reach verified addresses)." }
    : { id: "email", label: "Welcome and sign-in emails (Amazon SES)", state: "fallback", check: "config", latencyMs: null,
      detail: "No verified sender is configured, so welcome and sign-in notice emails are not sent. Sign-in code emails come from the Amplify backend and are unaffected." });

  services.push({ id: "nightly", label: "Overnight re-match and rollups (AWS Lambda)", state: "operational", check: "schedule", latencyMs: null,
    detail: "Scheduled for 02:00 UTC by EventBridge. This page cannot read its run history; it is invoked and logged in CloudWatch." });

  return { checkedAt: new Date(probes.now()).toISOString(), overall: overallState(services), services };
}

const STATES: readonly ServiceState[] = ["operational", "fallback", "down", "not_configured"];
const CHECKS: readonly CheckKind[] = ["live", "config", "schedule"];
const IDS: readonly ServiceId[] = ["database", "storage", "translation", "ai", "sms", "email", "nightly"];
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export function parseStatusReport(value: unknown): StatusReport {
  if (!record(value) || typeof value.checkedAt !== "string" || !Array.isArray(value.services)) throw new Error("No valid status returned.");
  const services = value.services.flatMap((s): ServiceStatus[] => {
    if (!record(s) || !IDS.includes(s.id as ServiceId) || !STATES.includes(s.state as ServiceState) || !CHECKS.includes(s.check as CheckKind)
      || typeof s.label !== "string" || typeof s.detail !== "string") return [];
    return [{ id: s.id as ServiceId, label: s.label, state: s.state as ServiceState, check: s.check as CheckKind, detail: s.detail,
      latencyMs: typeof s.latencyMs === "number" && Number.isFinite(s.latencyMs) ? s.latencyMs : null }];
  });
  if (services.length === 0) throw new Error("No valid status returned.");
  return { checkedAt: value.checkedAt, overall: overallState(services), services };
}
