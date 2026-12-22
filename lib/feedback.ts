export const REPO_URL = "https://github.com/Mahesh9teen/BackhaulLoop";

export const FEEDBACK_KINDS = [
  { id: "bug", label: "Something is broken", ghLabel: "bug" },
  { id: "idea", label: "I have an idea", ghLabel: "enhancement" },
  { id: "question", label: "I have a question", ghLabel: "question" },
] as const;

export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]["id"];

export const FEEDBACK_MAX = 1500;

export const isFeedbackKind = (v: string): v is FeedbackKind => FEEDBACK_KINDS.some((k) => k.id === v);

/**
 * A prefilled GitHub "new issue" link. Nothing is stored or sent by this app: the visitor reviews the
 * text on GitHub before submitting. Only the page path is added; no account, email or device details.
 */
export function feedbackUrl(input: { kind: FeedbackKind; message: string; path: string }): string | null {
  const message = input.message.trim().slice(0, FEEDBACK_MAX);
  if (!message) return null;
  const kind = FEEDBACK_KINDS.find((k) => k.id === input.kind) ?? FEEDBACK_KINDS[0];
  const firstLine = message.split(/\r?\n/)[0].slice(0, 70);
  const path = input.path.startsWith("/") ? input.path.slice(0, 200) : "/";
  const body = `${message}\n\n---\nPage: ${path}`;
  const params = new URLSearchParams({ title: `[${kind.id}] ${firstLine}`, body, labels: kind.ghLabel });
  return `${REPO_URL}/issues/new?${params.toString()}`;
}
