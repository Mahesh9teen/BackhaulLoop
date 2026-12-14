// Starts `next dev` wired to the already-running local Amplify backend.
// `aws amplifygen3 local run` stops before launching the dev server when a migration needs an extension the
// local image lacks (PostGIS), so this keeps local UI work possible. Usage: npm run dev:local
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

let endpoint;
try {
  endpoint = JSON.parse(readFileSync("amplify.local.json", "utf8")).local?.endpoint;
} catch {
  /* handled below */
}
if (!endpoint) {
  console.error("No local backend found. Start one first: aws amplifygen3 local run");
  process.exit(1);
}

const port = process.env.PORT ?? "3000";
console.log(`Using local backend ${endpoint} (app on http://localhost:${port})`);
const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, "dev", "-p", port], {
  stdio: "inherit",
  env: { ...process.env, AMPLIFY_BACKEND_URL: endpoint, AMPLIFY_BACKEND_PUBLISHABLE_KEY: "hpk_v1.local" },
});
child.on("exit", (code) => process.exit(code ?? 0));
