export interface TourStep {
  id: string;
  /** CSS selector of the element to spotlight. Steps whose element is missing or hidden are skipped. */
  selector: string;
  title: string;
  body: string;
}

export const TOUR_STEPS: readonly TourStep[] = [
  { id: "run", selector: '[data-tour="run"]', title: "Run the match", body: "Press this to pool five neighbourhood businesses' empty return trips with waiting deliveries. It needs no account." },
  { id: "nav", selector: '[data-tour="nav"]', title: "Everything lives here", body: "Workspace tools are open to everyone. Your fleet pages (trips, deliveries, loops, ledger) unlock when you sign in." },
  { id: "search", selector: '[data-tour="search"]', title: "Jump anywhere", body: "Open the command palette to go to any page or run an action. Press Ctrl K (or ⌘ K) from anywhere." },
  { id: "help", selector: '[data-tour="help"]', title: "Help for this page", body: "Every page has a short guide. Press ? at any time to open it, or visit the Help center for FAQs and guidelines." },
  { id: "account", selector: '[data-tour="account"]', title: "Your account", body: "Sign in, switch theme, send feedback, or install BackhaulLoop as an app from this menu." },
];

export const TOUR_STORAGE_KEY = "bhl-tour";

/** Keeps only the steps whose target is currently on screen, preserving order. */
export function availableSteps(isVisible: (selector: string) => boolean, steps: readonly TourStep[] = TOUR_STEPS): TourStep[] {
  return steps.filter((s) => isVisible(s.selector));
}

export const clampIndex = (index: number, length: number) => (length <= 0 ? 0 : Math.min(Math.max(index, 0), length - 1));

export interface Box { top: number; left: number; width: number; height: number }
export interface Size { width: number; height: number }

/** Places a card beside a spotlighted box: to the right of a tall one, otherwise below if it fits, else above, else pinned inside the viewport; always clamped. */
export function placeCard(target: Box, card: Size, viewport: Size, gap = 12, margin = 12): { top: number; left: number } {
  if (target.height > viewport.height * 0.6) {
    const right = target.left + target.width + gap;
    if (right + card.width + margin <= viewport.width) {
      return { top: Math.min(Math.max(target.top + 24, margin), Math.max(margin, viewport.height - card.height - margin)), left: right };
    }
  }
  const maxLeft = Math.max(margin, viewport.width - card.width - margin);
  const left = Math.min(Math.max(target.left + target.width / 2 - card.width / 2, margin), maxLeft);
  const below = target.top + target.height + gap;
  const above = target.top - gap - card.height;
  let top: number;
  if (below + card.height + margin <= viewport.height) top = below;
  else if (above >= margin) top = above;
  else top = Math.max(margin, Math.min(below, viewport.height - card.height - margin));
  return { top, left };
}
