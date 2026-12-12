/**
 * PLANS: how long each plan gives access for.
 *   durationDays: null  -> lifetime access (never expires)
 */
export const PLANS: Record<string, { durationDays: number | null }> = {
  monthly: { durationDays: 30 },
  quarterly: { durationDays: 90 },
  halfyearly: { durationDays: 180 },
  yearly: { durationDays: 365 },
  lifetime: { durationDays: null },
};

/**
 * Only these Graphy courses give app access.
 * Matched by product ID, with the exact title as a backup.
 * To change how long a course gives access, change "yearly" on BOTH of its lines.
 */
export const COURSE_TO_PLAN: Record<string, string> = {
  // HMS Combo | HMS Shikhar (4-in-1) + HMS Masterclass Online
  "6ad1c7e6c02fa463ea9654f0": "yearly",
  "HMS Combo | HMS Shikhar (4-in-1) + HMS Masterclass Online": "yearly",

  // HMS Masterclass Online
  "6ac4c221ce9048a6bc014427": "yearly",
  "HMS Masterclass Online": "yearly",
};

/** null = enrollments in any other course are ignored. */
export const DEFAULT_PLAN: string | null = null;