// Smoke test against a running local Amplify backend (`aws amplifygen3 local run`).
// Verifies Better Auth sign-up/sign-in and owner-only RLS on producer_profiles through the real SDK.
// Usage: node scripts/smoke-local.mjs [backendUrl]   (default: endpoint from amplify.local.json)
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { readFileSync } from "node:fs";

const url = process.argv[2] ?? JSON.parse(readFileSync("amplify.local.json", "utf8")).local.endpoint;
const key = "hpk_v1.local";
const stamp = Date.now();
let failures = 0;

const check = (ok, label) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) failures++;
};

async function signedInClient(name) {
  const client = createClient(url, key, { auth: { authMode: "token" } });
  const email = `${name}-${stamp}@example.com`;
  const password = "correct-horse-battery";
  const up = await client.auth.signUp.email({ email, password, name });
  if (up.error) throw new Error(`sign-up failed: ${JSON.stringify(up.error)}`);
  const inn = await client.auth.signIn.email({ email, password });
  if (inn.error) throw new Error(`sign-in failed: ${JSON.stringify(inn.error)}`);
  return client;
}

const alice = await signedInClient("alice");
const bob = await signedInClient("bob");

const anon = createClient(url, key, { auth: { authMode: "token" } });
const anonRead = await anon.from("producer_profiles").select("*");
check(anonRead.error != null || (anonRead.data ?? []).length === 0, "signed-out visitor cannot read profiles");

const made = await alice.from("producer_profiles").insert({ business_name: "Hearth Sourdough", vehicle_type: "ambient_van", preferred_lang: "es" });
check(!made.error, `alice creates her profile ${made.error ? JSON.stringify(made.error) : ""}`);

const mine = await alice.from("producer_profiles").select("business_name,vehicle_type,preferred_lang");
check(!mine.error && mine.data?.length === 1 && mine.data[0].business_name === "Hearth Sourdough", "alice reads back her own profile");

const theirs = await bob.from("producer_profiles").select("business_name");
check(!theirs.error && theirs.data?.length === 0, "bob (a rival) sees zero of alice's rows");

const badVehicle = await alice.from("producer_profiles").update({ vehicle_type: "hovercraft" }).eq("business_name", "Hearth Sourdough");
check(badVehicle.error != null, "invalid vehicle type is rejected by a CHECK constraint");

const forged = await alice.from("savings_ledger").insert({ business_id: "x", request_id: crypto.randomUUID(), role: "sender", amount_usd: 999 });
check(forged.error != null, "clients cannot forge savings ledger rows");

const session = await alice.auth.getSession();
check(Boolean(session.data?.session?.access_token), "getSession returns a JWT (used by /api/handoff)");

console.log(failures === 0 ? "\nAll smoke checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
