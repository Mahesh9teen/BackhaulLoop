import { REPO_URL } from "./feedback";

export const LIVE_URL = "https://backhaulloop.amplify.app";
export const PREVIEW_URL = "https://preview-7u7s--backhaulloop.amplify.app";
/** Set these when the video and article are published; until then those rows are simply not shown as links. */
export const VIDEO_URL: string | null = "https://www.youtube.com/watch?v=acUjc1kggWs";
export const ARTICLE_URL: string | null = "https://builder.aws.com/content/3OCOq9pSh0fqj2TkwzRfgdKGJ3p/backhaulloop-filling-every-empty-return-trip-on-aws-amplify";

export interface QuickStep { seconds: number; label: string; href: string; look: string }

export const QUICK_PATH: readonly QuickStep[] = [
  { seconds: 20, label: "Run the live simulator", href: "/dashboard/simulator", look: "Red dashed empty return legs turn into green pooled loops, with money saved, empty km used and CO₂ avoided counted up. No login." },
  { seconds: 25, label: "Switch Rival, Sender and Driver view", href: "/dashboard/simulator", look: "Pick a loop. As a rival you see only zone labels; the exact addresses unlock only after both sides press Accept." },
  { seconds: 20, label: "Read what was blocked, and why", href: "/dashboard/simulator", look: "Scroll to “Blocked, and why that is the point”: a delivery that would force backtracking and one that would mix smells were refused." },
  { seconds: 20, label: "Draw a route in the studio", href: "/dashboard/studio", look: "Place a pickup and drop-off; the live corridor check explains whether the van would have to backtrack." },
  { seconds: 15, label: "Check the economics", href: "/dashboard/roi", look: "Drag the match-rate slider: the sensitivity chart shows the model's most uncertain input, honestly flagged." },
  { seconds: 20, label: "See a real bakery's numbers", href: "/dashboard/case-study", look: "A named demo business, with every figure computed by the same engine." },
];

export interface Criterion { name: string; where: string; links: ReadonlyArray<{ label: string; href: string }> }

export const CRITERIA: readonly Criterion[] = [
  { name: "Technical innovation and originality", where: "PostGIS directional corridors, pgvector cargo safety and row-level-security blind privacy in one Postgres, with Translate, S3, Bedrock and a scheduled Lambda around it.",
    links: [{ label: "Under the hood", href: "/dashboard/about" }] },
  { name: "Craft and execution", where: "A zero-login simulator, graceful fallbacks, an installable app with an offline page, a live status page, and tests from unit to deployed-backend smoke test.",
    links: [{ label: "Reliability", href: "/dashboard/status" }, { label: "Tests and CI", href: `${REPO_URL}/actions` }] },
  { name: "Usefulness and impact", where: "A named user (a micro-bakery) with a computed day of savings, and a validation protocol that says plainly what is still unproven.",
    links: [{ label: "Case study", href: "/dashboard/case-study" }, { label: "Validation protocol", href: `${REPO_URL}/blob/main/docs/VALIDATION.md` }] },
  { name: "Creativity and storytelling", where: "Problem-first demo script and an article with an honest “aha” moment, including a real deploy failure and how it was diagnosed.",
    links: [{ label: "Article source", href: `${REPO_URL}/blob/main/docs/ARTICLE.md` }, { label: "Demo script", href: `${REPO_URL}/blob/main/docs/DEMO_SCRIPT.md` }] },
];

export interface Requirement { n: number; name: string; evidence: string; href: string | null; status: "done" | "pending" }

export const REQUIREMENTS: readonly Requirement[] = [
  { n: 1, name: "Agent Toolkit proof", evidence: "The aws-amplify skill is installed; a redacted transcript of real amplifygen3 deploys (including a failure diagnosed from logs) is committed.", href: `${REPO_URL}/tree/main/proof`, status: "done" },
  { n: 2, name: "Deployed on AWS Amplify", evidence: "Preview and production environments are both deployed on the Amplify Basic plan.", href: LIVE_URL, status: "done" },
  { n: 3, name: "Live public URL", evidence: "Loads with no login; the simulator needs no account.", href: LIVE_URL, status: "done" },
  { n: 4, name: "GitHub repo and README", evidence: "Public repository with a README covering run, test, deploy, cost and security.", href: REPO_URL, status: "done" },
  { n: 5, name: "Demo video under 3 minutes", evidence: VIDEO_URL ? "Public demo video." : "To be linked here when published.", href: VIDEO_URL, status: VIDEO_URL ? "done" : "pending" },
  { n: 6, name: "Article of 500+ words", evidence: ARTICLE_URL ? "Published on Builder Center." : "Written (about 1,700 words, all six sections); to be linked here when published.", href: ARTICLE_URL, status: ARTICLE_URL ? "done" : "pending" },
  { n: 7, name: "Category tag", evidence: "#commercial-potential", href: null, status: "done" },
  { n: 8, name: "Original, unpublished work", evidence: "Built after the December 7 launch; the first commit is dated December 10.", href: `${REPO_URL}/commits/main`, status: "done" },
];
