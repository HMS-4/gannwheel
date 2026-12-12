/**
 * EDIT THIS FILE to match your course platform.
 *
 * PLANS: how long each plan gives access for.
 *   durationDays: null  -> lifetime access (never expires)
 *
 * COURSE_TO_PLAN: maps the course / product ID (or exact course name)
 * that your course platform sends to one of the plans above.
 * Check the function logs after a test enrollment to see the exact
 * ID your platform sends, then add it here.
 */

export const PLANS: Record<string, { durationDays: number | null }> = {
  monthly: { durationDays: 30 },
  quarterly: { durationDays: 90 },
  yearly: { durationDays: 365 },
  lifetime: { durationDays: null },
};

export const COURSE_TO_PLAN: Record<string, string> = {
  // "1234567": "yearly",
  // "HMS Gann Degree - Monthly": "monthly",
};

/** Used when a course ID isn't in COURSE_TO_PLAN. */
export const DEFAULT_PLAN = "yearly";
