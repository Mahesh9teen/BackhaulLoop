/**
 * Small subsequence fuzzy matcher for the command palette.
 * Returns null when `query` doesn't match, otherwise a score (higher = better).
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const t = text.toLowerCase();

  const at = t.indexOf(q);
  if (at !== -1) {
    // A contiguous match always beats a scattered one; earlier and word-start matches rank higher.
    const wordStart = at === 0 || /[\s\-_/·]/.test(t[at - 1]);
    return 1000 - at * 4 + (wordStart ? 120 : 0) + (t === q ? 200 : 0);
  }

  let score = 0;
  let ti = 0;
  let streak = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found === -1) return null;
    const consecutive = found === ti;
    streak = consecutive ? streak + 1 : 0;
    const wordStart = found === 0 || /[\s\-_/·]/.test(t[found - 1]);
    score += 10 + streak * 6 + (wordStart ? 8 : 0) - Math.min(found - ti, 6);
    ti = found + 1;
  }
  return score;
}

export interface Rankable {
  label: string;
  keywords?: readonly string[];
}

/** Ranks items by their best-matching field; non-matches are dropped. Empty query keeps the original order. */
export function rankItems<T extends Rankable>(items: readonly T[], query: string): T[] {
  if (!query.trim()) return [...items];
  const scored: Array<{ item: T; score: number; index: number }> = [];
  items.forEach((item, index) => {
    const label = fuzzyScore(query, item.label);
    const kw = (item.keywords ?? []).map((k) => fuzzyScore(query, k)).filter((s): s is number => s !== null);
    const best = Math.max(label ?? -Infinity, ...kw.map((s) => s - 40));
    if (Number.isFinite(best)) scored.push({ item, score: best, index });
  });
  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map((s) => s.item);
}
