**DRAFT - not reviewed by a lawyer - not legal advice**

# Privacy Notice (draft)

Draft version: 2026-12-26. This describes what the code in this repository stores and does. It is not a promise beyond the code.

## Who is responsible

Controller: [OPERATOR NAME], [POSTAL ADDRESS], [CONTACT EMAIL]. [DATA PROTECTION CONTACT, IF REQUIRED - to be decided with a lawyer.]

## Hosting and services we rely on

- **Cloudflare**: hosts the Worker (application code) and the D1 database. Observability logging is enabled in the Worker configuration (`wrangler.jsonc`). [WHAT CLOUDFLARE LOGS CONTAIN AND HOW LONG IT IS KEPT - to be confirmed.]
- **GitHub**: sign-in (OAuth) and the GitHub API. We read public repository data, and we check whether you are an administrator of a repository you register.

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
| API tokens | Let your tools act for you | Stored as SHA-256 hashes only. The label you choose is stored. Expiry: agent tokens 7 days by default (max 30), sync tokens 90 days. |
| Task reservations (claims) | Prevent two people working the same task | Your id, project, model, effort, agent tool, times. |
| Outcome history (attempts) | Statistics and credit | Project, function identifier (a hash), outcome, reason, tier, model, effort, duration, token counts, time. No code or transcripts. |
| Submissions | Credit and verification | Function identifier and fingerprint (hashes), claim id, size, tier, pull request number, status, verification, model, effort, duration, token counts. |
| Project records | Listing and review | Slug, name, summary, repository name, default branch, target, platform, architecture, compiler, maintainer id, accepted terms version and time, legal basis, review note. |
| Follows and marathon votes | Personalised work selection and choosing the marathon game | The games, consoles and franchises you follow; which project you voted for and when. Deleted with your account. |
| Marathon participation | Event records | Which marathon a claim or submission was part of. |
| Audit log | Security and accountability | Actor id, action, a subject text (for example a project slug, or a login for suspensions), time. |

Function identifiers and fingerprints are hashes derived from project names and target bytes. They do not contain source code. [WHETHER THESE COUNT AS PERSONAL OR COPYRIGHT-RELEVANT DATA - to be decided with a lawyer.]

We do not store source code, assembly, binaries, ROMs or assets.

## What is public

- If your public profile is on: your login, avatar, account creation time, and aggregated contribution statistics on your profile page.
- Your login appears in the activity feed and leaderboard only when your profile is public.
- Project pages show project details and aggregated statistics. Model names are shown as self-reported, in aggregate.

## Why we use it

[LEGAL BASIS FOR EACH PURPOSE UNDER GDPR - to be decided with a lawyer.] The session cookie and its data are needed to provide the sign-in you asked for.

## Export and deletion (in the app)

- **Export** (`GET /api/me/export`): returns your GitHub id, login, account creation time, up to 5,000 of your submissions, and up to 5,000 of your outcome records.
- **Delete account** (`DELETE /api/me`): deletes your sessions and API tokens, ends your live task reservations, removes your avatar URL and login, replaces your GitHub id with a placeholder, and turns your profile private. The account row itself stays, under a placeholder login such as `deleted-<id>`.
- After deletion, your submissions and outcome records remain as contribution facts, no longer linked to a visible identity. Audit entries that mention your login (for example an administrator suspension) are kept.
- Projects you maintain are **not** deleted by account deletion. [HANDLING OF PROJECTS WHEN A MAINTAINER DELETES THEIR ACCOUNT - to be decided.]

## How long we keep data

- Sessions: removed after they expire (checked hourly).
- Expired API tokens: filtered out, not deleted by a scheduled job.
- Claims, submissions, outcome records, audit log, and project records: no deletion schedule is implemented. [RETENTION PERIODS - to be decided with a lawyer.]

## Transfers outside the EU/EEA

[WHERE CLOUDFLARE AND GITHUB PROCESS DATA, AND THE TRANSFER MECHANISM - to be confirmed.]

## Your rights

[DATA SUBJECT RIGHTS PROCESS AND CONTACT - to be completed. Export and deletion exist in the app today. Access, correction, objection and complaint to a supervisory authority need a lawyer's review.]

## Changes

[HOW CHANGES TO THIS NOTICE ARE PUBLISHED - to be decided.]
