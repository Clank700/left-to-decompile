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

/** What a new project may choose as its platform, grouped for the form. Older rows may hold other values. */
export const PLATFORMS = {
  Nintendo: ["NES", "Super Nintendo", "Virtual Boy", "Nintendo 64", "GameCube", "Wii", "Wii U", "Nintendo Switch", "Nintendo Switch 2",
    "Game Boy", "Game Boy Color", "Game Boy Advance", "Nintendo DS", "Nintendo 3DS"],
  PlayStation: ["PlayStation", "PlayStation 2", "PlayStation 3", "PlayStation 4", "PlayStation 5", "PlayStation Portable", "PlayStation Vita"],
  Xbox: ["Xbox", "Xbox 360", "Xbox One", "Xbox Series X/S"],
  Sega: ["Master System", "Game Gear", "Mega Drive / Genesis", "Sega CD", "Sega 32X", "Sega Saturn", "Dreamcast"],
  "Other consoles": ["Atari 2600", "Atari 5200", "Atari 7800", "Atari Lynx", "Atari Jaguar", "ColecoVision", "Intellivision",
    "PC Engine / TurboGrafx-16", "Neo Geo", "Neo Geo Pocket", "WonderSwan", "3DO", "Philips CD-i", "N-Gage"],
  "Computers and phones": ["Windows PC", "DOS", "Linux", "Mac", "Amiga", "Atari ST", "Commodore 64", "ZX Spectrum", "Amstrad CPC",
    "MSX", "Apple II", "PC-98", "X68000", "FM Towns", "Android", "iOS", "Java ME"],
  "Everything else": ["Arcade", "Other"],
} as const;

/** Why a project may be listed. LTD hosts none of its code in any case. */
export const BASES = ["original", "open_licensed", "authorized", "community"] as const;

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
  /** Reported matches with no pull request yet. Linked ones do not count, so a pull request can be large. */
  userUnlinkedSubmissions: 60,
  userClaimsPerDay: 100,
  unlinkedSubmissionSeconds: 48 * 60 * 60,
  linkedSubmissionSeconds: 45 * 24 * 60 * 60,
  agentTokenDays: 7,
  syncTokenDays: 30,
  /** Charged per report request on top of its functions, so empty requests are not free. */
  syncRequestCost: 50,
  // Each report also costs syncRequestCost, so 40,000 fits about 32,000 new functions:
  // more than the largest project surveyed, and about 64,000 of the 100,000 daily rows.
  syncFunctionsPerDayApproved: 40_000,
  syncFunctionsPerDayDraft: 40_000,
  /** One contributor's unaccepted reports in one project: a quarter of what is open, at least this many. */
  pendingPerProjectFloor: 50,
  /** A pull request nobody has touched for this long stops holding its functions. */
  linkedIdleSeconds: 30 * 24 * 60 * 60,
  projectsPerMaintainer: 3,
  tokensPerUser: 10,
  followsPerUser: 100,
  /** Rows per answer when the site shows a contributor their own run. */
  runPage: 1000,
  personalHistory: 5000,
} as const;

const hex = (min: number, max: number) => z.string().regex(new RegExp(`^[0-9a-f]{${min},${max}}$`));
const fid = hex(32, 32);
const model = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,63}$/);
const effort = z.enum(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);
const count = z.number().int().min(0).max(1_000_000_000);
export const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/);

const line = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\r\n<>]*$/);
const image = z.enum(["png", "jpg", "webp"]);

export const reportSchema = z.strictObject({
  schema: z.literal("ltd.report/1"),
  target: z.string().regex(/^[A-Za-z0-9._-]{1,48}$/),
  revision: hex(40, 40),
  /** The index `revision` this difference was computed against. */
  based_on: hex(40, 40).nullable(),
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
  /** What the repository declares about itself in .ltd/. */
  meta: z
    .strictObject({ marathon: z.boolean(), franchise: line(40).optional(), cover: image.optional(), banner: image.optional() })
    .optional(),
});
export type Report = z.infer<typeof reportSchema>;

export const claimSchema = z.strictObject({
  project: slug.optional(),
  count: z.number().int().min(1).max(LIMITS.claimBatch).default(3),
  min_tier: z.number().int().min(1).max(6).default(1),
  max_tier: z.number().int().min(1).max(6).default(3),
  /** Several choices at once. `project` and the tier range above still work. */
  projects: z.array(slug).min(1).max(20).optional(),
  tiers: z.array(z.number().int().min(1).max(6)).min(1).max(6).optional(),
  followed: z.boolean().optional(),
  /** Only for a contributor who cannot build the marathon project. */
  skip_marathon: z.boolean().optional(),
  model: model.optional(),
  effort: effort.optional(),
  agent: model.optional(),
});

/** `from` is the last submission id already seen, so a refresh reads only what is new. */
export const runSchema = z.strictObject({
  since: z.coerce.number().int().min(0),
  from: z.coerce.number().int().min(0).optional(),
});

export const followSchema = z.strictObject({
  kind: z.enum(["project", "console", "franchise"]),
  value: line(60),
  follow: z.boolean(),
});

export const voteSchema = z.strictObject({ marathon_id: z.number().int().positive(), project: slug });

export const marathonSchema = z.strictObject({
  starts_at: z.number().int().positive(),
  vote_closes_at: z.number().int().positive(),
});

export const MARATHON_SECONDS = 24 * 60 * 60;

/** Time windows offered on statistics. */
export const WINDOWS = { "24h": 86400, "7d": 7 * 86400, "30d": 30 * 86400, "90d": 90 * 86400, all: 0 } as const;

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

export const registerSchema = z.strictObject({
  repo: z.string().regex(/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/),
  slug,
  name: line(60),
  summary: line(280),
  target: z.string().regex(/^[A-Za-z0-9._-]{1,48}$/),
  platform: z.enum(Object.values(PLATFORMS).flat()),
  arch: line(40),
  compiler: line(60),
  /** What the maintainer says; an admin confirms or corrects it. */
  basis: z.enum(BASES),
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
/** Several at once: everything in one pull request, or the listed reports. */
export const decisionsSchema = z
  .strictObject({ decision: z.enum(["accept", "reject"]), pr_number: z.number().int().positive().optional(), ids: z.array(z.number().int().positive()).min(1).max(200).optional() })
  .refine((v) => (v.pr_number === undefined) !== (v.ids === undefined), "Give a pull request or a list of ids.");

export const reviewSchema = z.strictObject({
  decision: z.enum(["approve", "reject", "suspend"]),
  legal_basis: z.enum(BASES).optional(),
  note: z.string().max(280).optional(),
  /** The synced revision the reviewer looked at. Required to approve a project with art. */
  revision: z.string().regex(/^[0-9a-f]{40}$/).optional(),
});
