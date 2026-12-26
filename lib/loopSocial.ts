/** Shared rules for ratings, trust facts and the loop chat. Pure, so the screens stay thin and the wording is tested. */

export const RATING_TAGS = [
  { id: "on_time", label: "On time", positive: true },
  { id: "careful_handling", label: "Careful handling", positive: true },
  { id: "friendly", label: "Friendly", positive: true },
  { id: "clear_instructions", label: "Clear instructions", positive: true },
  { id: "accurate_description", label: "Accurate description", positive: true },
  { id: "late", label: "Late", positive: false },
  { id: "damaged", label: "Damaged goods", positive: false },
  { id: "hard_to_reach", label: "Hard to reach", positive: false },
] as const;

export const MAX_TAGS = 4;
export const COMMENT_MAX = 300;
export const MESSAGE_MAX = 500;

export interface TrustFacts {
  ratingCount: number;
  averageStars: number | null;
  loopsCompleted: number;
  loopsCancelled: number;
  topTags: string[];
}

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** Reads the database's trust summary defensively: anything unexpected becomes a harmless zero rather than a crash or a made-up score. */
export function parseTrust(value: unknown): TrustFacts | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  return {
    ratingCount: num(v.rating_count),
    averageStars: typeof v.average_stars === "number" && Number.isFinite(v.average_stars) ? v.average_stars : null,
    loopsCompleted: num(v.loops_completed),
    loopsCancelled: num(v.loops_cancelled),
    topTags: Array.isArray(v.top_tags) ? v.top_tags.filter((t): t is string => typeof t === "string").slice(0, 3) : [],
  };
}

export const tagLabel = (id: string) => RATING_TAGS.find((t) => t.id === id)?.label ?? id;

/** One honest sentence. An average appears only from three ratings (the database enforces it); before that the person is simply new. */
export function trustLine(t: TrustFacts): string {
  const loops = `${t.loopsCompleted} ${t.loopsCompleted === 1 ? "loop" : "loops"} completed`;
  const rating = t.averageStars !== null ? `${t.averageStars.toFixed(1)} ★ from ${t.ratingCount} ratings`
    : t.ratingCount > 0 ? `${t.ratingCount} ${t.ratingCount === 1 ? "rating" : "ratings"} so far`
      : "no ratings yet";
  const cancelled = t.loopsCancelled > 0 ? ` · ${t.loopsCancelled} cancelled` : "";
  return t.loopsCompleted === 0 && t.ratingCount === 0 ? "New to BackhaulLoop: no completed loops or ratings yet" : `${loops} · ${rating}${cancelled}`;
}

export const toggleTag = (tags: readonly string[], id: string): string[] =>
  tags.includes(id) ? tags.filter((t) => t !== id) : tags.length >= MAX_TAGS ? [...tags] : [...tags, id];

const RATING_ERRORS: Record<string, string> = {
  not_delivered: "You can rate a loop once it has been delivered.",
  rating_window_closed: "Ratings close 14 days after delivery.",
  already_rated: "You have already rated this loop.",
  not_a_party: "Only the two businesses in a loop can rate it.",
  invalid_stars: "Choose 1 to 5 stars.",
  invalid_tags: "Pick up to four of the listed tags.",
  comment_too_long: `Keep the comment under ${COMMENT_MAX} characters.`,
};
export function ratingErrorMessage(message: string | undefined): string {
  const hit = Object.keys(RATING_ERRORS).find((code) => (message ?? "").includes(code));
  return hit ? RATING_ERRORS[hit] : "We could not save your rating. Try again.";
}

const CHAT_ERRORS: Record<string, string> = {
  chat_closed: "This chat is closed. It opens when both sides accept and closes 7 days after delivery.",
  chat_rate_limited: "You have sent a lot of messages this hour. Please wait a little.",
  invalid_message: `Write between 1 and ${MESSAGE_MAX} characters.`,
  not_a_party: "Only the two businesses in this loop can chat.",
};
export function chatErrorMessage(message: string | undefined): string {
  const hit = Object.keys(CHAT_ERRORS).find((code) => (message ?? "").includes(code));
  return hit ? CHAT_ERRORS[hit] : "We could not send that message. Try again.";
}

export const unreadLabel = (n: number) => (n <= 0 ? "" : n > 9 ? "9+" : String(n));

export interface ChatMessage { id: number; sender_id: string; body: string; created_at: string }

/** Appends new messages without duplicating any already shown, keeping them in id order. */
export function mergeMessages(current: readonly ChatMessage[], incoming: readonly ChatMessage[]): ChatMessage[] {
  const seen = new Set(current.map((m) => m.id));
  return [...current, ...incoming.filter((m) => !seen.has(m.id))].sort((a, b) => a.id - b.id);
}
