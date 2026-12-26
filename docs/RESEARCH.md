# Platform and report research

Checked 2026-12-26. Values are from the linked primary documentation; “UNVERIFIED” means the cited primary sources did not settle the point.

## Cloudflare Workers Free

- **Request quota:** 100,000 Worker requests per account per day; resets at midnight UTC. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- **CPU:** 10 ms CPU time per HTTP request. Network waiting does not count as CPU time. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- **Subrequests:** 50 subrequests per invocation; additionally, up to 1,000 subrequests to internal Cloudflare services. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- **Static assets:** requests served as static assets without invoking a Worker script are free and unlimited. [Static Assets billing and limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
- **Bundle:** 64 MiB uncompressed Worker bundle limit, across Free and Paid plans. [Worker size limit changelog](https://developers.cloudflare.com/changelog/post/2026-09-04-increased-worker-size-limit/)

## D1 Free

- **Daily quota:** 5 million rows read and 100,000 rows written; daily quotas reset at 00:00 UTC. [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- **Index writes:** a write involving an indexed column adds at least one written row for the index, in addition to the table row. Creating an index writes a row for each indexed table row. [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) · [D1 index guidance](https://developers.cloudflare.com/d1/best-practices/use-indexes/)
- **Database size:** 500 MB per database on Free. [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
- **Queries per Worker invocation:** 1,000 on Free. A `db.batch()` counts as one query toward this limit, not one per statement. [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
- **Bound parameters:** 100 per query. [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
- **SQL statement length:** 100,000 bytes (100 KB). [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
- **String, BLOB, or row size:** maximum 2,000,000 bytes (2 MB). [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)

## Workers Rate Limiting binding

- **Free-plan eligibility:** UNVERIFIED. Cloudflare’s binding documentation gives Wrangler `ratelimits` examples and a minimum Wrangler version, but does not state plan eligibility. [Rate Limiting binding docs](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)

## Cache API and workers.dev

- **`caches.default` on `*.workers.dev`:** No. Cloudflare’s Cache API example documentation says Cache API operations on `*.workers.dev` deployments have no effect; use a custom domain or route. [R2 Cache API example](https://developers.cloudflare.com/r2/examples/cache-api/)
- Workers Cache is a separate feature and its docs say it can run on `workers.dev`; this should not be confused with the `caches.default` Cache API. [Workers Cache](https://developers.cloudflare.com/workers/cache/)

## GitHub OAuth and repository response

- **OAuth app client credentials for public REST data:** Yes. GitHub documents Basic authentication using `client_id:client_secret` to fetch public data. Primary limit is 5,000 requests/hour per OAuth app, or 15,000/hour for an app owned by a GitHub Enterprise Cloud organization. [REST API rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)
- **No-scope OAuth token and `GET /repos/{owner}/{repo}` `permissions`:** UNVERIFIED. GitHub documents that no-scope OAuth tokens have read-only public-information access, and the repository endpoint documents a `permissions` field, but the reviewed primary docs do not confirm whether this exact combination exposes `permissions.admin` for a public repository. [OAuth scopes](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps) · [Get a repository](https://docs.github.com/en/rest/repos/repos#get-a-repository)
- **OAuth app web flow PKCE:** Yes. Authorization requests accept `code_challenge` and `code_challenge_method`; GitHub requires `S256` (not `plain`) when supplied, and token exchange accepts `code_verifier`. [Authorizing OAuth apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)

## GitHub Actions OIDC

- **Issuer:** `https://token.actions.githubusercontent.com`. [OIDC reference](https://docs.github.com/en/actions/reference/security/oidc)
- **JWKS URL:** `https://token.actions.githubusercontent.com/.well-known/jwks`, advertised by GitHub’s OIDC discovery document at `https://token.actions.githubusercontent.com/.well-known/openid-configuration`. [OIDC discovery document](https://token.actions.githubusercontent.com/.well-known/openid-configuration)
- **Relevant claims:** `repository`, `repository_id`, `ref`, `sha`, `event_name`, and `aud`. GitHub lists these in its claim reference/discovery document. `aud` defaults to the repository owner URL and can be customized by the token requester. [OIDC reference](https://docs.github.com/en/actions/reference/security/oidc) · [OIDC discovery document](https://token.actions.githubusercontent.com/.well-known/openid-configuration)
- **Workflow permission:** `id-token: write` at workflow or job level is required to request an OIDC token. This permission enables token retrieval; it does not itself grant write access to other resources. [OIDC reference](https://docs.github.com/en/actions/reference/security/oidc)

## objdiff `report.json`

- The JSON report is the proto3 JSON representation of objdiff’s `Report` message. Schema: [`report.proto`](https://github.com/encounter/objdiff/blob/main/crates/objdiff-core/src/report.proto) (repository source URL; path availability UNVERIFIED here).
- Top-level `Report`: `measures`, repeated `units`, numeric `version`, repeated `categories`. `ReportUnit`: `name`, `measures`, repeated `sections`, repeated `functions`, `metadata`. `ReportItem`: `name`, `size`, `fuzzy_match_percent`, `metadata`, optional `address`. Unit metadata includes `complete`, `module_name`, `module_id`, `source_path`, `progress_categories`, and `auto_generated`. [objdiff report.proto](https://github.com/encounter/objdiff/blob/main/crates/objdiff-core/src/report.proto)
- **JSON serialization of int64/uint64 sizes:** UNVERIFIED from the allowed primary sources available here. The proto declares `size` and `address` as `uint64`; the example below uses decimal strings as the standard proto3 JSON representation. [objdiff report.proto](https://github.com/encounter/objdiff/blob/main/crates/objdiff-core/src/report.proto)
- Tiny illustrative example (optional/default fields omitted):

```json
{
  "version": 2,
  "units": [{
    "name": "src/main.o",
    "functions": [{
      "name": "main",
      "size": "16",
      "fuzzy_match_percent": 100,
      "address": "4096"
    }],
    "metadata": {"source_path": "src/main.c"}
  }]
}
```
