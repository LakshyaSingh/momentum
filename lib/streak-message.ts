/** The line under the streak, shared by the card and its glass scene copy. */
export function streakMessage({
  current,
  longest,
  resting,
}: {
  current: number;
  longest: number;
  /** Today is a planned day off and nothing has been logged. */
  resting: boolean;
}): string {
  if (resting) {
    return current > 0 ? "Day off today. Your streak is safe." : "Day off today. Enjoy it.";
  }
  if (current === 0) return "Log one application today to start your streak.";
  if (current < longest) return `Your record is ${longest} days. You can break it.`;
  if (current >= 100) return "Few people get this far. Keep going.";
  if (current >= 30) return "This is who you are now. A job-hunt machine.";
  return "Don't break the chain.";
}
