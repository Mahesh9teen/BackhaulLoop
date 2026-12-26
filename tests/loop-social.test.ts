import { describe, expect, it } from "vitest";
import {
  chatErrorMessage, mergeMessages, parseTrust, ratingErrorMessage, tagLabel, toggleTag, trustLine, unreadLabel, type ChatMessage,
} from "@/lib/loopSocial";

describe("parseTrust", () => {
  it("reads the database summary and ignores anything unexpected", () => {
    expect(parseTrust({ rating_count: 4, average_stars: 4.3, loops_completed: 6, loops_cancelled: 1, top_tags: ["on_time", 7, "friendly", "a", "b"] }))
      .toEqual({ ratingCount: 4, averageStars: 4.3, loopsCompleted: 6, loopsCancelled: 1, topTags: ["on_time", "friendly", "a"] });
    expect(parseTrust({ rating_count: "x", average_stars: null, top_tags: "nope" })).toEqual({ ratingCount: 0, averageStars: null, loopsCompleted: 0, loopsCancelled: 0, topTags: [] });
    expect(parseTrust(null)).toBeNull();
    expect(parseTrust("text")).toBeNull();
  });
});

describe("trustLine", () => {
  const base = { ratingCount: 0, averageStars: null, loopsCompleted: 0, loopsCancelled: 0, topTags: [] };
  it("calls a brand-new business new, never inventing a score", () => {
    expect(trustLine(base)).toMatch(/^New to BackhaulLoop/);
  });
  it("shows an average only when the database supplied one", () => {
    expect(trustLine({ ...base, loopsCompleted: 8, ratingCount: 5, averageStars: 4.6 })).toBe("8 loops completed · 4.6 ★ from 5 ratings");
    expect(trustLine({ ...base, loopsCompleted: 1, ratingCount: 2 })).toBe("1 loop completed · 2 ratings so far");
    expect(trustLine({ ...base, loopsCompleted: 2, ratingCount: 1 })).toBe("2 loops completed · 1 rating so far");
    expect(trustLine({ ...base, loopsCompleted: 3 })).toBe("3 loops completed · no ratings yet");
  });
  it("mentions cancellations only when there are some", () => {
    expect(trustLine({ ...base, loopsCompleted: 3, loopsCancelled: 2 })).toContain("2 cancelled");
    expect(trustLine({ ...base, loopsCompleted: 3 })).not.toContain("cancelled");
  });
});

describe("tags", () => {
  it("toggles tags, capped at four", () => {
    expect(toggleTag([], "on_time")).toEqual(["on_time"]);
    expect(toggleTag(["on_time"], "on_time")).toEqual([]);
    const full = ["on_time", "friendly", "late", "damaged"];
    expect(toggleTag(full, "hard_to_reach")).toEqual(full);
    expect(toggleTag(full, "late")).toEqual(["on_time", "friendly", "damaged"]);
  });
  it("labels known tags and passes unknown ones through", () => {
    expect(tagLabel("careful_handling")).toBe("Careful handling");
    expect(tagLabel("mystery")).toBe("mystery");
  });
});

describe("messages", () => {
  it("explains database refusals in plain words and falls back safely", () => {
    expect(ratingErrorMessage("already_rated")).toMatch(/already rated/);
    expect(ratingErrorMessage("rating_window_closed")).toMatch(/14 days/);
    expect(ratingErrorMessage("boom")).toMatch(/could not save/);
    expect(ratingErrorMessage(undefined)).toMatch(/could not save/);
    expect(chatErrorMessage("chat_closed")).toMatch(/7 days after delivery/);
    expect(chatErrorMessage("chat_rate_limited")).toMatch(/wait/);
    expect(chatErrorMessage("zzz")).toMatch(/could not send/);
  });
  it("labels unread counts compactly", () => {
    expect([0, -1, 3, 9, 10, 250].map(unreadLabel)).toEqual(["", "", "3", "9", "9+", "9+"]);
  });
  it("merges new messages in id order without duplicates", () => {
    const m = (id: number): ChatMessage => ({ id, sender_id: "a", body: String(id), created_at: "2026-12-26T10:00:00Z" });
    expect(mergeMessages([m(1), m(3)], [m(2), m(3), m(4)]).map((x) => x.id)).toEqual([1, 2, 3, 4]);
    expect(mergeMessages([], [m(2), m(1)]).map((x) => x.id)).toEqual([1, 2]);
  });
});
