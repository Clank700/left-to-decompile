**DRAFT - not reviewed by a lawyer - not legal advice**

# Privacy Notice (draft)

Draft version: 2026-12-26. This describes what the code in this repository stores and does. It is not a promise beyond the code.

## Who is responsible

The operator, who goes by "Unlinked_Dev". For anything about your data, write to silt-chaffing-clay@duck.com or [@Unlinked_Dev on X](https://x.com/Unlinked_Dev).

## Hosting and services we rely on

- **Cloudflare**: hosts the Worker (application code) and the D1 database. Observability logging is enabled in the Worker configuration (`wrangler.jsonc`). As the host, Cloudflare processes your IP address and request details.
- **GitHub**: sign-in (OAuth) and the GitHub API. We read public repository data, and we check whether you are an administrator of a repository you register. On the Maintain page we also ask GitHub for the public repositories you administer, so you can pick one, and whether the setup files of your registered project have arrived. That answer is shown to you and not stored.
- **Email and X**: if you contact us, your message passes through DuckDuckGo Email Protection and the operator's mailbox, or through X.

Project cover and banner images are loaded by your browser directly from GitHub, which sees your IP address.

No advertising, analytics or tracking services are part of the server or web front end code.

## What we store

| Data | Why | Notes |
| --- | --- | --- |
| GitHub numeric id, login, avatar URL, account creation time | Account and attribution | Avatar URL is removed on deletion. |
| Suspended flag, public-profile flag | Access control; whether your profile and activity are shown | Public profile is **on by default**. You can switch it off in the app. |
| Session record | Keeps you signed in | Only a SHA-256 hash of the session value is stored, plus your GitHub access token, encrypted (AES-GCM). Sessions last 14 days. |
| Session cookie | Keeps you signed in | Strictly necessary only. HttpOnly, Secure, SameSite=Lax. No other cookies are set by the server code. |
| Sign-in state cookie | Protects the GitHub sign-in against forgery | Short-lived (10 minutes), removed when sign-in completes. |
| GitHub access token | Checks repository administrator rights | Requested **with no scopes**: public data only. Encrypted at rest. Deleted with your session. |
| API tokens | Let your tools act for you | Stored as SHA-256 hashes only. The label you choose is stored. Expiry: agent tokens 7 days by default (max 30), sync tokens 30 days. |
| Task reservations (claims) | Prevent two people working the same task | Your id, project, model, effort, agent tool, times. |
| Outcome history (attempts) | Statistics and credit | Project, function identifier (a hash), outcome, reason, tier, model, effort, duration, token counts, time. No code or transcripts. |
| Submissions | Credit and verification | Function identifier and fingerprint (hashes), claim id, size, tier, pull request number, status, verification, model, effort, duration, token counts. |
| Project records | Listing and review | Slug, name, summary, repository name, default branch, target, platform, architecture, compiler, maintainer id, accepted terms version and time, what it is listed as, review note, and when its maintainer removed it. |
| Follows and marathon votes | Personalised work selection and choosing the marathon game | The games, consoles and franchises you follow; which project you voted for and when. Deleted with your account. |
| Marathon participation | Event records | Which marathon a claim or submission was part of. |
| Audit log | Security and accountability | Actor id, action, a subject text (for example a project slug, or a login for suspensions), time. |

Function identifiers and fingerprints are hashes derived from project names and target bytes. They do not contain source code.

We do not store source code, assembly, binaries, ROMs or assets.

## What is public

- If your public profile is on: your login, avatar, account creation time, and aggregated contribution statistics on your profile page.
- Your login appears in the activity feed and leaderboard only when your profile is public.
- Project pages show project details and aggregated statistics. Model names are shown as self-reported, in aggregate.

## Why we use it

To let you sign in, to hand out work without two people doing the same piece, to give credit, and to stop abuse. The table above gives the reason for each kind of data.

## Export and deletion (in the app)

- **Export** (`GET /api/me/export`): returns your GitHub id, login, account creation time, up to 5,000 of your submissions, and up to 5,000 of your outcome records.
- **Delete account** (`DELETE /api/me`): deletes your sessions and API tokens, ends your live task reservations, removes your avatar URL and login, replaces your GitHub id with a placeholder, and turns your profile private. The account row itself stays, under a placeholder login such as `deleted-<id>`.
- After deletion, your submissions and outcome records remain as contribution facts, no longer linked to a visible identity. Audit entries that mention your login (for example an administrator suspension) are kept.
- Projects you maintain are **not** deleted by account deletion. Remove them first with "Remove my project" on the Maintain page, or write to us.

## How long we keep data

- Sessions: removed after they expire (checked hourly).
- Expired API tokens: filtered out, not deleted by a scheduled job.
- Claims, submissions, outcome records, audit log, and project records: kept until they are deleted by hand. Write to us if you want yours deleted.

## Transfers outside the EU/EEA

Cloudflare and GitHub are companies based in the United States and process data there and in other countries. Their own privacy notices describe how.

## Your rights

You can export and delete your data in the app at any time. For access, correction, deletion or an objection that the app does not cover, write to silt-chaffing-clay@duck.com. You can also complain to the data protection authority where you live.

## Changes

Changes are published on this page. The draft version at the top shows the date.
