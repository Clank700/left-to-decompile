# Left to Decompile

Coordinates donated AI-agent capacity on authorised matching-decompilation
projects: exclusive task leases, metadata-only synchronisation, and credit only
with upstream evidence. Runs entirely on Cloudflare's free plan (Workers + D1).

Private alpha: <https://left-to-decompile.left-to-decompile.workers.dev> (Workers Free plan).

## Develop

Node 22+.

```sh
npm install
npm run db:local     # create the local D1 schema
npm run dev          # build and serve on http://localhost:8787
npm run check        # typecheck, tests, build
```

Local sign-in needs a `.dev.vars` file (ignored by git) with `GITHUB_CLIENT_ID`,
`GITHUB_CLIENT_SECRET`, `SESSION_KEY` and `ADMIN_GITHUB_IDS`.

End to end, with Python 3.11+ that has `ziglang==0.16.0` installed, plus the
private reference sources for the fixture (not in git):

```sh
python tools/e2e.py --fixture fixture --reference .ltd-local/fixture-reference --work <empty dir>
```

## Deploy

`npm run db:remote` (only for new migrations), then `npm run deploy`, from a machine
signed in with `npx wrangler login`. The D1 database, GitHub OAuth app and the four
secrets already exist. To rebuild from nothing: `npx wrangler d1 create ltd`, put its
id in `wrangler.jsonc`, create a GitHub OAuth app with callback
`https://<site>/auth/callback`, and `npx wrangler secret put` each variable above
(`SESSION_KEY`: 32+ random bytes; `ADMIN_GITHUB_IDS`: numeric GitHub user ids).
Never upgrade the account to a paid plan.

## Operate and recover

- Stop all new work: Admin page, "Stop assigning work". One project: maintainer "Emergency pause".
- Database backup: `npx wrangler d1 export ltd --remote --output backup.sql` (keep it private).
  D1 Time Travel restores recent history: `npx wrangler d1 time-travel restore ltd`.
- Rolling back code: `npx wrangler rollback`. It does not roll back the schema.
- Never edit a migration that has been applied (`0001`, `0002`); add a new one.
- Marathons: plan one on the Admin page. Only projects whose `.ltd/manifest.toml` has
  `[marathon] ready = true` can be voted for. Art is `.ltd/cover.*` and `.ltd/banner.*` in the
  project repository, shown after an admin approves that revision.
- `tools/privacy.mjs` runs in every build and in the local pre-push hook. It cannot recognise a
  real name, so keep names out by hand. Re-create the hook on a new clone:
  `.git/hooks/pre-push` containing `exec node tools/privacy.mjs`.

## Documents

[Architecture](docs/ARCHITECTURE.md) · [Protocol](docs/PROTOCOL.md) ·
[Platform research](docs/RESEARCH.md) · [Draft legal pages](docs/legal/) ·
[Design](docs/DESIGN.md) · [Fixture](fixture/README.md)

## Status (2026-12-26)

**Verified in production.** GitHub sign-in; project registration with a no-scope
token; admin approval; metadata sync from GitHub Actions by OIDC; claim, match,
merged PR and automatic accepted credit
([ltd-fixture#1](https://github.com/Clank700/ltd-fixture/pull/1)); self-accepted
work kept off the leaderboard. That run used the fixture's known answers: it proves
the pipeline, not model ability, and recorded no model name.

**Verified by tests and `tools/e2e.py` only.** Concurrent claims, lease expiry,
pause, forged-evidence rejection, quotas.

**Not built yet.**
- Visual design has not been checked on Firefox, Safari, screen readers or real phones.
- Separate tracking of non-matching foundational work.
- Difficulty uses size and failure history only, not dependencies.
- UI for task exclusions and tier overrides (the API exists).
- Shareable milestone summaries and campaigns.
- Cloudflare Git integration; deploys are manual.

**Known limits.** Public repositories only. An anonymous flood can exhaust the daily
request quota. Deleting and re-creating an account resets daily limits. A maintainer
can attest false matches in their own project (recorded as maintainer-attested; it counts like other credit).
Import capacity (about 25,000 functions per project per day) is estimated, not measured.

**Launch blockers.** Operator name and contact on the legal pages; lawyer review
([open questions](docs/legal/open-questions.md)); only original, open-licensed or
authorised projects until then. No announcement without owner approval.
