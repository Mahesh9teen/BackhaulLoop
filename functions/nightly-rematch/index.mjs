// Nightly BackhaulLoop job, run by Amazon EventBridge Scheduler.
// There is no signed-in user on a schedule, so it calls the Amplify backend with the function's own IAM role
// (`service_role`). That role may execute only the three functions below; see migrations/20261212000001_nightly_jobs.sql.
//
//   0. run_recurring_schedules(): post the next 7 days of every active recurring trip and delivery schedule (idempotent)
//   1. rematch_open_requests(): retire legs that already left, then propose the best safe leg for each waiting request
//   2. refresh_ledger_rollups(): rebuild the per-business and neighbourhood CO2 / savings rollups

const REMATCH_LIMIT = 200;
const LOCAL_URL = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/;

/** Calls one backend function and throws a readable error if it fails. */
async function call(admin, name, args) {
  const { data, error } = await admin.rpc(name, args);
  if (error) throw new Error(`${name} failed: ${error.code ?? "error"}: ${error.message}`);
  return data;
}

/**
 * Runs all jobs against an already-built backend client. Both are idempotent, so a retry is always safe.
 * One job failing never skips the others; any failure is thrown at the end so the invocation is marked failed.
 */
export async function runNightlyJob(admin, log = console.log) {
  const result = { recurring: null, rematch: null, rollups: null };
  const failures = [];

  for (const [key, name, args] of [
    ["recurring", "run_recurring_schedules", { p_max: 500 }],
    ["rematch", "rematch_open_requests", { p_max: REMATCH_LIMIT }],
    ["rollups", "refresh_ledger_rollups", undefined],
  ]) {
    try {
      result[key] = await call(admin, name, args);
    } catch (err) {
      failures.push(err.message);
    }
  }

  log(JSON.stringify({ job: "nightly", ...result, failures }));
  if (failures.length > 0) throw new Error(failures.join("; "));
  return result;
}

/** Builds the full-access client. Deployed: the function's IAM role. Local: the publishable key, no AWS credentials. */
async function buildAdminClient(env) {
  const url = env.AMPLIFY_BACKEND_URL;
  if (!url) throw new Error("AMPLIFY_BACKEND_URL is not set");

  const { createClient } = await import("@aws-amplifygen3/backend-client-js");
  if (LOCAL_URL.test(url)) return createClient(url, env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? "hpk_v1.local");

  const { fromNodeProviderChain } = await import("@aws-sdk/credential-providers");
  return createClient(url, { awsCredentialsProvider: fromNodeProviderChain() });
}

export const handler = async () => runNightlyJob(await buildAdminClient(process.env));
