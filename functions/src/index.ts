import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { logger } from "firebase-functions";
import { timingSafeEqual } from "node:crypto";

import { PLANS, COURSE_TO_PLAN, DEFAULT_PLAN } from "./plans.js";

initializeApp();
const db = getFirestore();

// Set once with: firebase functions:secrets:set ENROLLMENT_WEBHOOK_SECRET
const WEBHOOK_SECRET = defineSecret("ENROLLMENT_WEBHOOK_SECRET");

type Action = "grant" | "revoke" | "ignore";

interface Enrollment {
  email: string;
  action: Action;
  plan: string;
  courseId: string | null;
  courseName: string | null;
  /** Expiry date sent by the platform itself, if any. */
  platformExpiry: Date | null;
}

// ---------- helpers ----------

type Json = Record<string, unknown>;

/** Safely reads a nested value like get(body, "payload.user.email"). */
function get(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>(
    (cur, key) => (cur && typeof cur === "object" ? (cur as Json)[key] : undefined),
    obj,
  );
}

function firstString(obj: unknown, paths: string[]): string | null {
  for (const p of paths) {
    const v = get(obj, p);
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Fallback for payloads whose exact shape isn't known (Graphy doesn't
 * publish one): searches the whole payload for a field whose name
 * matches `keyPattern`, preferring learner/user fields.
 */
function deepFind(obj: unknown, keyPattern: RegExp, accept: (v: string) => boolean): string | null {
  const preferred: string[] = [];
  const others: string[] = [];
  const walk = (node: unknown, parentKey: string, depth: number) => {
    if (!node || typeof node !== "object" || depth > 6) return;
    for (const [key, value] of Object.entries(node as Json)) {
      const v = typeof value === "number" ? String(value) : value;
      if (typeof v === "string" && keyPattern.test(key) && accept(v.trim())) {
        const ctx = `${parentKey}.${key}`.toLowerCase();
        (/(learner|user|student|customer|buyer)/.test(ctx) ? preferred : others).push(v.trim());
      } else if (value && typeof value === "object") {
        walk(value, key, depth + 1);
      }
    }
  };
  walk(obj, "", 0);
  return preferred[0] ?? others[0] ?? null;
}

function secretMatches(provided: string | undefined, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Events that must NOT give access (e.g. Graphy's "Init Transaction"
// fires before payment succeeds).
const IGNORE_WORDS = ["init", "pending", "failed", "profile", "complet", "publish", "subscriber"];

const REVOKE_WORDS = ["revoke", "refund", "cancel", "unenroll", "expire", "delete", "remove", "deactivat"];

/** Finds a course in plans.ts, ignoring upper/lower case and extra spaces. */
function lookupCourse(key: string): string | null {
  const clean = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();
  const wanted = clean(key);
  for (const [name, plan] of Object.entries(COURSE_TO_PLAN)) {
    if (clean(name) === wanted) return plan;
  }
  return null;
}

/**
 * Turns the payload from your course platform (Thinkific, Teachable,
 * Zapier / Pabbly / Make, or a manual call) into one Enrollment.
 * It checks the field names these tools commonly use.
 */
function normalize(body: unknown): Enrollment | null {
  const rawEmail = firstString(body, [
    "Learner Email",           // Graphy
    "email",
    "payload.user.email",      // Thinkific
    "object.user.email",       // Teachable
    "data.user.email",
    "user.email",
    "student.email",
    "data.email",
    "customer.email",
    "learner.email",
    "data.learner.email",
    "payload.email",
  ]) ?? deepFind(body, /e-?mail/i, (v) => EMAIL_RE.test(v));
  if (!rawEmail || !EMAIL_RE.test(rawEmail)) return null;

  const eventText = [
    firstString(body, ["action", "event", "type", "topic", "status", "data.event"]),
    firstString(body, ["resource"]),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  const action: Action = REVOKE_WORDS.some((w) => eventText.includes(w))
    ? "revoke"
    : IGNORE_WORDS.some((w) => eventText.includes(w))
      ? "ignore"
      : "grant";

  const courseId = firstString(body, [
    "courseId",
    "payload.course.id",
    "object.course.id",
    "data.course.id",
    "course.id",
    "productId",
    "product.id",
    "payload.product_id",
    "product_id",
    "data.productId",
    "data.product.id",
    "itemId",
  ]) ?? deepFind(body, /^(product_?id|course_?id|item_?id|package_?id)$/i, (v) => v.length > 0);
  const courseName = firstString(body, [
    "Course Name",             // Graphy
    "courseName",
    "payload.course.name",
    "object.course.name",
    "data.course.name",
    "course.name",
    "productName",
    "product.name",
    "productTitle",
    "title",
    "data.productTitle",
    "data.product.title",
  ]) ?? deepFind(body, /^(product_?(name|title)|course_?(name|title))$/i, (v) => v.length > 0);

  const explicitPlan = firstString(body, ["plan"]);
  const plan =
    (explicitPlan && PLANS[explicitPlan] ? explicitPlan : null) ??
    (courseId && lookupCourse(courseId)) ??
    (courseName && lookupCourse(courseName)) ??
    DEFAULT_PLAN;

  // Enrollments in courses not listed in plans.ts don't give access.
  if (!plan && action === "grant") {
    return {
      email: rawEmail.toLowerCase(),
      action: "ignore",
      plan: "none",
      courseId,
      courseName,
      platformExpiry: null,
    };
  }

  // Expiry: use the platform's own expiry date if it sends one,
  // otherwise calculate it from the plan's duration.
  const platformExpiry = firstString(body, ["expiresAt", "payload.expiry_date", "object.expires_at", "expiry_date"]);
  const platformExpiryDate =
    platformExpiry && !Number.isNaN(Date.parse(platformExpiry)) ? new Date(platformExpiry) : null;

  return {
    email: rawEmail.toLowerCase(),
    action,
    plan: plan ?? "none",
    courseId,
    courseName,
    platformExpiry: platformExpiryDate,
  };
}

// ---------- the webhook ----------

export const enrollmentWebhook = onRequest(
  { secrets: [WEBHOOK_SECRET], region: "asia-south1", cors: false },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).send("Use POST");
      return;
    }

    // The secret can come as ?key=... in the URL (works with every platform)
    // or as an "x-webhook-secret" header.
    const provided =
      (typeof req.query.key === "string" ? req.query.key : undefined) ??
      req.get("x-webhook-secret") ??
      undefined;
    if (!secretMatches(provided, WEBHOOK_SECRET.value())) {
      logger.warn("Rejected webhook: bad or missing secret");
      res.status(401).send("Unauthorized");
      return;
    }

    // Logged so you can see exactly what your platform sends.
    logger.info("Enrollment webhook received", { body: req.body });

    // Accept JSON, form-encoded, plain-text JSON, or a one-item array.
    let body: unknown = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch { /* leave as is */ }
    }
    if (Array.isArray(body)) body = body[0];

    const enrollment = normalize(body);
    if (!enrollment) {
      logger.error("Could not find an email in the payload");
      // 200 so the platform doesn't keep retrying a payload we can't use.
      res.status(200).json({ ok: false, reason: "no email found" });
      return;
    }

    if (enrollment.action === "ignore") {
      logger.info("Event ignored (not an enrollment, or a course that doesn't give access)", {
        email: enrollment.email,
        courseId: enrollment.courseId,
        courseName: enrollment.courseName,
      });
      res.json({ ok: true, action: "ignored" });
      return;
    }

    const ref = db.collection("enrollments").doc(enrollment.email);

    if (enrollment.action === "revoke") {
      await ref.set(
        { status: "revoked", revokedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() },
        { merge: true },
      );
      logger.info("Access revoked", { email: enrollment.email });
      res.json({ ok: true, action: "revoke", email: enrollment.email });
      return;
    }

    // Work out the expiry. A renewal before expiry adds time on top of
    // what's left, so students don't lose days by renewing early.
    const existing = (await ref.get()).data();

    // Platforms sometimes send the same event twice (Graphy can fire both
    // "New Enrollment" and "Success Transaction" for one purchase, and retries
    // failed deliveries). Ignore a repeat for the same course within 30 minutes
    // so the student's time isn't added twice.
    const lastAt = existing?.lastEnrolledAt instanceof Timestamp ? existing.lastEnrolledAt.toMillis() : 0;
    if (
      existing?.status === "active" &&
      existing.courseId === enrollment.courseId &&
      Date.now() - lastAt < 30 * 60 * 1000
    ) {
      logger.info("Duplicate enrollment event ignored", { email: enrollment.email });
      res.json({ ok: true, action: "duplicate-ignored", email: enrollment.email });
      return;
    }

    let expiresAt: Date | null = enrollment.platformExpiry;
    if (!expiresAt) {
      const days = PLANS[enrollment.plan]?.durationDays ?? null;
      if (days !== null) {
        const currentExpiry: Date | null =
          existing?.status === "active" && existing.expiresAt instanceof Timestamp
            ? existing.expiresAt.toDate()
            : null;
        const start = currentExpiry && currentExpiry.getTime() > Date.now() ? currentExpiry.getTime() : Date.now();
        expiresAt = new Date(start + days * 24 * 60 * 60 * 1000);
      }
    }

    await ref.set(
      {
        email: enrollment.email,
        status: "active",
        plan: enrollment.plan,
        courseId: enrollment.courseId,
        courseName: enrollment.courseName,
        expiresAt: expiresAt ? Timestamp.fromDate(expiresAt) : null,
        updatedAt: FieldValue.serverTimestamp(),
        lastEnrolledAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    logger.info("Access granted", {
      email: enrollment.email,
      courseId: enrollment.courseId,
      courseName: enrollment.courseName,
      plan: enrollment.plan,
      expiresAt: expiresAt?.toISOString() ?? "never",
    });
    res.json({ ok: true, action: "grant", email: enrollment.email, plan: enrollment.plan });
  },
);