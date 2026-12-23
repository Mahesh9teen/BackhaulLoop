import type { ServiceId } from "./status";

export interface AwsService {
  id: string;
  name: string;
  role: string;
  why: string;
  cost: string;
  /** Links the row to a live status check when one exists. */
  statusId?: ServiceId;
  /** False for pieces that are built and tested but not switched on in the live deployment. */
  live: boolean;
}

export const AWS_SERVICES: readonly AwsService[] = [
  { id: "amplify", name: "AWS Amplify (Gen 3): hosting, PostgreSQL 17, Better Auth, data API", role: "Serves the Next.js app and provides the whole backend: accounts, the database and the REST data API.",
    why: "One platform instead of separate hosting, auth and database services; row-level security runs on the caller's identity.", cost: "$0 on the Basic plan within its published limits.", statusId: "database", live: true },
  { id: "postgis", name: "PostGIS and pgvector (inside the same PostgreSQL)", role: "PostGIS decides if a delivery lies along a driver's route and comes after the pickup. pgvector holds 8-number cargo profiles that block unsafe pairings and rank safe ones.",
    why: "Matching, cargo safety and privacy are enforced in one transactional database, with no separate GIS, vector or authorization service.", cost: "Included with the Amplify backend.", live: true },
  { id: "s3", name: "Amazon S3", role: "Private storage for pickup and delivery photos, uploaded through short-lived presigned links bound to content type and size.",
    why: "Photos never pass through the app server and are readable only by the two parties.", cost: "AWS free tier (5 GB for 12 months), then cents. Not covered by the Amplify plan.", statusId: "storage", live: true },
  { id: "translate", name: "Amazon Translate", role: "Translates a sender's handling note into the driver's language for signed-in users.",
    why: "Drivers who read another language still get clear instructions; if Translate is unavailable a built-in phrasebook covers it.", cost: "AWS free tier (2M characters/month for 12 months). Not covered by the Amplify plan.", statusId: "translation", live: true },
  { id: "lambda", name: "AWS Lambda and Amazon EventBridge Scheduler", role: "Every night at 02:00 UTC it proposes safe loops for deliveries still waiting and rebuilds the savings and CO₂ rollups.",
    why: "Batch work runs with its own narrowly scoped IAM role instead of any key in the browser; businesses still must accept before an address unlocks.", cost: "One short run a night, far inside the always-free allowances.", statusId: "nightly", live: true },
  { id: "bedrock", name: "Amazon Bedrock (optional)", role: "Suggests cargo traits from a description and gives advisory feedback on one handoff photo after an explicit click.",
    why: "Helps a busy shopkeeper fill in safety details; it can only raise a safety flag, never lower one.", cost: "Pay per use, and only when a model is configured. Off by default.", statusId: "ai", live: true },
  { id: "ses", name: "Amazon SES and Web Push dispatcher", role: "Emails and browser pushes for proposals, pickups and deliveries, driven by the transactional notification outbox.",
    why: "Built and unit-tested, but not deployed here: it needs a verified sender, and its per-minute schedule would keep a free-plan database awake.", cost: "Not running, so $0 today.", live: false },
  { id: "sns", name: "Amazon SNS (text-message codes)", role: "Texts a 6-digit code to a new account's mobile number. Codes are generated and checked by our own database functions, stored only as salted hashes.",
    why: "The Amplify backend has no phone sign-in, so phone verification is built here. It stays off until the AWS account is enabled for SMS and the app role may publish; until then numbers are saved as unverified.", cost: "Pay per message, only when switched on. Not running, so $0 today.", statusId: "sms", live: false },
  { id: "cloudwatch", name: "Amazon CloudWatch Logs", role: "Receives the Lambda's one-line JSON run summary.", why: "Lets an operator see what each nightly run proposed.", cost: "Free tier 5 GB, billed separately beyond it.", live: true },
];

export interface Decision { title: string; body: string }

export const DECISIONS: readonly Decision[] = [
  { title: "One database does the whole job", body: "Directional corridors (ST_LineLocatePoint), cargo-safety vectors and blind privacy (row-level security) live in one PostgreSQL transaction. Nothing can be matched without passing all three." },
  { title: "Privacy by construction", body: "Rivals only ever see zone labels. Exact addresses unlock after both sides accept, and a sender sees the driver live only while their own stop is next." },
  { title: "Every dependency has a fallback", body: "No backend: the simulator still works. No Translate: a phrasebook. No model: built-in rules. The app degrades instead of breaking." },
  { title: "Honest numbers", body: "Prices, savings and CO₂ come from fixed, labelled assumptions. Nothing on screen claims a measured result that was not measured." },
  { title: "Tested where it matters", body: "Unit and component tests, SQL behaviour tests against a real PostGIS and pgvector database, concurrent-booking race tests and an end-to-end smoke test against the deployed backend." },
];

export const ARCHITECTURE_FLOW: readonly string[] = [
  "Browser → Amplify hosting (Next.js) → Amplify backend (PostgreSQL 17 with PostGIS, pgvector and row-level security, Better Auth)",
  "Next.js API routes → Amazon S3 (photos), Amazon Translate (notes) and Amazon Bedrock (advice), each with a fallback",
  "EventBridge Scheduler → AWS Lambda → the same SQL matching rules, using its own IAM role",
];
