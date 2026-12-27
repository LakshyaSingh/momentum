/**
 * Values the page hands to the 3D stage. The stage reads them once per frame,
 * so writing one never re-renders React.
 */
export const stageBus = {
  /** Applications shown on the goal ring, 0 to RING_GOAL. */
  ring: 0,
  /** Bumped when someone logs one by hand; sends a ripple through the ring. */
  pulse: 0,
  /** Applications logged so far in the assistant conversation. */
  chat: 0,
  /** The closing button is hovered or focused: today's block lights up. */
  today: false,
  /** Applications a day being chosen in the first run. Splits the goal ring. */
  goal: 3,
  /** How far the first run has read the job posting, 0 to 1. */
  read: 0,
};

export const RING_GOAL = 5;

/** Sample numbers. They add up to 371, one block each. */
export const FUNNEL = [
  { label: "Applied", count: 200, token: "applied" },
  { label: "Responses", count: 104, token: "screen" },
  { label: "Interviews", count: 44, token: "interview" },
  { label: "Final round", count: 18, token: "final" },
  { label: "Offers", count: 5, token: "offer" },
] as const;

export const APP_SCREENS = ["dashboard", "applications", "analytics", "calendar"] as const;
