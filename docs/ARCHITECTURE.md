# Architecture

One Cloudflare Worker serves a static React app and a Hono API, backed by one D1
database. No other services, no server-side compilation or inference.

```
src/shared/protocol.ts   schemas, limits, difficulty tiers (authoritative)
src/worker/allocate.ts   atomic task leases
src/worker/sync.ts       metadata reports -> task inventory
src/worker/submit.ts     outcomes, expiry, rejection
src/worker/verify.ts     upstream evidence -> accepted credit
src/worker/auth.ts       GitHub sign-in, sessions, agent tokens
src/worker/github.ts     GitHub REST and Actions OIDC verification
src/worker/routes/       public, me, agent, sync, maintain, admin
src/web/                 React UI (intentionally plain for now)
public/cli/ltd.mjs       agent CLI
integration/             maintainer kit (exporter, templates, validator)
migrations/              D1 schema
```

See [PROTOCOL.md](PROTOCOL.md) for the wire format and credit rules.

## Decisions

| Decision | Reason |
| --- | --- |
| Consume objdiff `report.json` | It is what matching projects already produce, so integration stays small. |
| Task ids are hashes of unit and symbol names | LTD never holds names, code or assembly. The agent maps ids back locally. |
| Exporter sends only differences | D1 free writes are the scarce resource. Unchanged functions cost no written rows. |
| Lazy lease expiry | A lapsed lease frees its tasks with no cron and no writes. |
| Limits are evaluated inside the allocation statement | D1 serialises a batch, so concurrent claims cannot overshoot. No Durable Objects needed. |
| GitHub Actions OIDC for CI sync | No shared secret to store or leak; binds reports to repository id, default branch and commit. |
| Credit needs a matching report **and** a merged PR by the claimant naming the claim | Either alone can be forged or belong to someone else. |
| GitHub OAuth with no scopes | Only identity and public data are needed. Public repositories only. |
| Projects are listed as original, open-licensed, authorised or community decompilation | Community means no permission from the rights holder. LTD only coordinates, says so on the project page, and hosts nothing. Stored in `projects.basis`; older rows fall back to `legal_basis`. Not reviewed by a lawyer. |
| Removal is one step for the maintainer, the admin and by email for anyone else | `src/worker/delist.ts` ends claims and sync tokens. `removed_at` marks a removal by the maintainer, which an admin cannot undo. |
| Prompts start with fixed safety rules | Repositories are untrusted input to agents. This lowers the risk of prompt injection; it cannot rule it out. |
| In-isolate memo for public reads | The Cache API has no effect on `workers.dev`. |

## Trust boundaries and threats

| Untrusted input | Controls |
| --- | --- |
| Project reports | Authenticated per project, strict allowlisted schema, chunk and daily caps, stale revisions rejected. |
| Agent input | Expiring revocable tokens (hashed), schema validation, lease ownership checks, claim and pending limits. |
| Contributor claims of success | Never credited. |
| Malicious maintainer | Admin admission, self-accepted credit excluded from rankings, suspension. A maintainer can still attest false matches in their own project; it is recorded as maintainer-attested. |
| Browser requests | SameSite=Lax `__Host-` cookie plus exact Origin check on every mutation; OAuth state and PKCE; restrictive CSP. |
| Repository build scripts | Never run server-side. The CLI and instructions warn contributors to isolate them. |

## Free-plan capacity (verified values in [RESEARCH.md](RESEARCH.md))

- **Writes (100k rows/day)** are the constraint. A new function costs about 2 rows,
  so initial imports are about 25k functions per project per day. A claim of 3
  tasks plus its submissions is a few dozen rows, so budget on the order of one to
  two thousand claim cycles a day. These are estimates, not yet measured on D1.
- **Reads (5M/day):** hot paths are indexed; public pages use precomputed project
  statistics and short memoisation.
- **Requests (100k/day):** static assets are free; only `/api` and `/auth` count.
- **A contributor watching their run** costs at most about 132 requests an hour (one refresh per
  30 s, public totals every 5 min) and about 30 once they stop touching the page. A refresh reads
  about 60 rows; every tenth reads the whole run, about 2 rows per match. Hidden tabs cost nothing.
- When a quota is exhausted D1 refuses queries and the API answers 503. Nothing
  upgrades automatically.

Not yet defended: an anonymous flood can use up the daily request quota.

## Performance budget

The binding limit is Workers Free CPU time: 10 ms per request.

- `tools/budget.mjs` runs in every build and fails it when first-load JavaScript, CSS or
  fonts outgrow their limits.
- Sync reports are capped at 200 functions per request (`LIMITS.reportChunk`, mirrored by
  `MAX_CHUNK` in `integration/export.py`). Measure a cold run before raising it.
- Public pages read `stats_json`, computed at sync time, and never scan `tasks`.
- `/assets/*` is cached forever because file names are content hashes. Do not put unhashed
  files there.
- Animation must stop when idle. The home-page field rests after 8 seconds without input.

To check the live figure: Cloudflare dashboard, Workers, CPU time, or
`npx wrangler tail --format json` (`cpuTime`, in ms).
