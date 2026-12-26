import { z } from "zod";

export const TERMS_VERSION = "2026-12-26";
export const TERMS_TEXT =
  "Contributions coordinated through Left to Decompile are expected to be AI-assisted or " +
  "AI-generated. Successful matching is established through the project's compiler and " +
  "binary-verification procedures. Maintainers retain responsibility for reviewing and " +
  "accepting contributions, including source quality and compliance with project standards.";

/** Bump when the thresholds change so old statistics stay interpretable. */
export const TIER_VERSION = 1;
export const TIER_MAX_BYTES = [32, 96, 256, 640, 1536] as const;
export const TIER_NAMES = ["Straightforward", "Routine", "Intermediate", "Advanced", "Expert", "Research-level"] as const;

export function tierForSize(size: number): number {
  const i = TIER_MAX_BYTES.findIndex((max) => size <= max);
  return i === -1 ? 6 : i + 1;
}

export const LIMITS = {
  // Sized for the Workers Free 10 ms CPU limit: a cold 400-function chunk took about 9 ms to validate.
  reportChunk: 200,
  claimBatch: 10,
  leaseSeconds: 30 * 60,
  leaseMaxSeconds: 6 * 60 * 60,
  userActiveTasks: 20,
  userPendingSubmissions: 60,
  userClaimsPerDay: 100,
  unlinkedSubmissionSeconds: 48 * 60 * 60,
  linkedSubmissionSeconds: 45 * 24 * 60 * 60,
  agentTokenDays: 7,
  syncTokenDays: 30,
  /** Charged per report request on top of its functions, so empty requests are not free. */
  syncRequestCost: 50,
  syncFunctionsPerDayApproved: 25_000,
  syncFunctionsPerDayDraft: 5_000,
  projectsPerMaintainer: 3,
  tokensPerUser: 10,
} as const;

const hex = (min: number, max: number) => z.string().regex(new RegExp(`^[0-9a-f]{${min},${max}}$`));
const fid = hex(32, 32);
const model = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,63}$/);
const effort = z.enum(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);
const count = z.number().int().min(0).max(1_000_000_000);
export const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/);

export const reportSchema = z.strictObject({
  schema: z.literal("ltd.report/1"),
  target: z.string().regex(/^[A-Za-z0-9._-]{1,48}$/),
  revision: hex(40, 40),
  committed_at: z.number().int().positive(),
  functions: z
    .array(
      z.strictObject({
        id: fid,
        unit: hex(16, 16),
        size: z.number().int().min(1).max(4_000_000),
        matched: z.boolean(),
        fingerprint: hex(16, 64),
      }),
    )
    .max(LIMITS.reportChunk),
  remove: z.array(fid).max(LIMITS.reportChunk).default([]),
  final: z.boolean(),
});
export type Report = z.infer<typeof reportSchema>;

export const claimSchema = z.strictObject({
  project: slug.optional(),
  count: z.number().int().min(1).max(LIMITS.claimBatch).default(3),
  min_tier: z.number().int().min(1).max(6).default(1),
  max_tier: z.number().int().min(1).max(6).default(3),
  model: model.optional(),
  effort: effort.optional(),
});

export const claimRefSchema = z.strictObject({
  claim_ids: z.array(z.uuid()).min(1).max(20),
});

export const submitSchema = z.strictObject({
  claim_id: z.uuid(),
  results: z
    .array(
      z.strictObject({
        id: fid,
        outcome: z.enum(["matched", "failed", "released"]),
        reason: z.enum(["nonmatching", "too_hard", "missing_prerequisite", "bad_metadata", "budget", "other"]).optional(),
        duration_s: count.optional(),
        tokens_in: count.optional(),
        tokens_out: count.optional(),
      }),
    )
    .min(1)
    .max(LIMITS.claimBatch),
});

export const linkPrSchema = z.strictObject({
  claim_id: z.uuid(),
  pr_number: z.number().int().min(1).max(10_000_000),
});

export const syncTokenSchema = z.strictObject({ label: z.string().trim().min(1).max(40) });

export const tokenSchema = z.strictObject({
  label: z.string().trim().min(1).max(40),
  project: slug.optional(),
  days: z.number().int().min(1).max(30).default(LIMITS.agentTokenDays),
});

const line = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\r\n<>]*$/);

export const registerSchema = z.strictObject({
  repo: z.string().regex(/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/),
  slug,
  name: line(60),
  summary: line(280),
  target: z.string().regex(/^[A-Za-z0-9._-]{1,48}$/),
  platform: line(40),
  arch: line(40),
  compiler: line(60),
  accept_terms: z.literal(TERMS_VERSION),
});

export const projectSettingsSchema = z.strictObject({
  paused: z.boolean().optional(),
  lock_unit: z.boolean().optional(),
  max_active_tasks: z.number().int().min(0).max(500).optional(),
});

export const taskAdminSchema = z.strictObject({
  ids: z.array(fid).min(1).max(100),
  action: z.enum(["exclude", "include", "set_tier"]),
  tier: z.number().int().min(1).max(6).optional(),
});

export const decisionSchema = z.strictObject({ decision: z.enum(["accept", "reject"]) });

export const reviewSchema = z.strictObject({
  decision: z.enum(["approve", "reject", "suspend"]),
  legal_basis: z.enum(["original", "open_licensed", "authorized"]).optional(),
  note: z.string().max(280).optional(),
});
