export const START_TOUR_EVENT = "bhl:start-tour";
export const OPEN_FEEDBACK_EVENT = "bhl:open-feedback";

/** Tiny window-event bus so menus, the command palette and the help center can trigger shell dialogs without prop drilling. */
export const startTour = () => window.dispatchEvent(new Event(START_TOUR_EVENT));
export const openFeedback = () => window.dispatchEvent(new Event(OPEN_FEEDBACK_EVENT));
