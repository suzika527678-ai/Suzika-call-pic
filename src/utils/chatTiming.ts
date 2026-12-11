/**
 * Computes a natural, human-like total response delay (ms) that mixes quick
 * replies and slightly slower pauses so AI responses feel organic rather than
 * robotic or uniformly timed.
 */
export function computeHumanReplyDelayMs(userText: string, replyText: string): number {
  const cleanUser = (userText || '').trim();
  const cleanReply = (replyText || '').trim();
  const roll = Math.random();

  let targetMs: number;
  if (roll < 0.42) {
    // Fast natural reply (~1.8s – 3.0s)
    targetMs = 1800 + Math.floor(Math.random() * 1200);
  } else if (roll < 0.8) {
    // Medium conversational pace (~3.4s – 5.6s)
    targetMs = 3400 + Math.floor(Math.random() * 2200);
  } else {
    // Natural pause (~6.0s – 8.2s)
    targetMs = 6000 + Math.floor(Math.random() * 2200);
  }

  // Longer replies take a bit more "typing" time
  if (cleanReply.length > 90) {
    targetMs = Math.max(targetMs, 2600 + Math.floor(Math.random() * 1200));
  }

  // Long user messages naturally take slightly longer to read
  if (cleanUser.length > 80 && targetMs < 2400) {
    targetMs += 700;
  }

  return Math.min(8500, Math.max(1800, targetMs));
}
