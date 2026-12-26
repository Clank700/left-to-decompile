# Frictionless contribution: plan

Status on 2026-12-26: **proposal plus a local proof of concept. Nothing here is deployed.**

Source: an instruction written by another agent and passed on by the Operator ("build what makes the
most sense"). Research input: `.ltd-local/LTD_RECON.zip`. Discussed between three models (Sonnet,
Opus, Astra); their objections are folded in below. Fixed: 0 EUR, no production deploy without
approval, no dependence on other hosted decompilation platforms.

| Document | Covers |
| --- | --- |
| [PACKAGE_SPEC.md](PACKAGE_SPEC.md) | Function packages for game-free matching |
| [MAINTAINERS.md](MAINTAINERS.md) | Enrolment, ownership, PR batching, backpressure, migration |
| [PRIVACY_LIBRARY.md](PRIVACY_LIBRARY.md) | Private game library and its threat model |
| [CAPACITY_AND_AGENTS.md](CAPACITY_AND_AGENTS.md) | Measurements, load figures, allocation, MCP vs CLI |

## What the proof of concept showed

On our own C fixture (`poc/instant/`):

- An exporter produced a 2.5 KB package with 4 of 7 open functions. The other 3 were skipped because
  their stubs span several lines, a limit of the prototype.
- A small model (Claude Haiku 5.5) given only the unpacked task folders matched all 4, using 9
  compile checks in total. It was told not to read anything else and reported that it did not.
- The matches were applied to a copy of the repository, whose own build then went from 7/14 to 11/14.
- Negative controls fail as they should: another called function, global, offset, constant,
  immediate or symbol name; hostile compiler options and includes.

It did **not** show: a real game, a proprietary compiler, functions with references (the four had
none; only the negative controls exercise that), a package published by CI, or a pull request being
opened, merged and credited. The fixture is small and simple, so the model's success rate says
nothing about real targets.

## Order of work

1. **Review limit and batching** (MAINTAINERS.md). Useful today, with or without anything else.
2. **Finish the proof to a merged pull request** on `ltd-fixture`: package published by CI, hash
   registered through sync, `ltd` work/check/deliver, green CI, credit.
3. **Find one real maintainer who says yes.** Without one, instant mode has no supply.
4. **Owner enrolment** with numeric owner id and transfer suspension.
5. **Instant mode in production**, only for projects that opt in to publishing.
6. **Capacity changes** before any promotion.
7. Private library, then MCP, only if asked for by real use.

Changed from the instruction: no MCP server yet; no library sync; "instant" is offered only where the
compiler is freely downloadable; no new dashboard; allocation stays as it is apart from small fixes.

## Unresolved assumptions

| Assumption | How to settle it |
| --- | --- |
| Some maintainer will publish target bytes | Ask one. Most shortlisted projects in the research use proprietary compilers or restrict AI work. |
| Publishing target bytes is lawful for a given game | Legal advice. Owning a repository does not give rights in the game's code. |
| Sending those bytes to a model provider is acceptable | Same advice; say so in the publishing consent. |
| A local match usually survives upstream CI | Measure on the first real project (headers, flags, unit context can differ). |
| Workers CPU stays under 10 ms for the new routes | Deploy to a separate test Worker and read `cpuTime`; local runs cannot show it. |
| 8 work cycles per agent per day | A guess that drives the capacity figures; replace with real data. |
| Maintainers can absorb the output | Probably the real ceiling, well below infrastructure limits. |

## Problems found in the current live site

These exist now, independent of the plan:

- **Game ownership can leak.** Profiles are public by default and list contributions per project.
  Contributing to a project that needs a copy of the game implies owning it (PRIVACY_LIBRARY.md).
- **Maintainer "accept" credits without compiler verification or a merge.** It is recorded as
  maintainer-attested, but the site's wording should not call it verified.
- **A claim that finds nothing reads every open task** (2029 rows for 2000 tasks).

## Decisions for the Operator

1. **Profiles:** leave per-project contributions public by default, or hide projects that need the
   game unless the contributor turns it on? Recommended: hide by default.
2. **Contacting a maintainer:** may one be drafted for you to send (suggested: Melee, which allows AI
   matching)? Nobody has been contacted.
3. **Who may enrol:** owner only, or owner approves once and names other maintainers? Recommended:
   the second, otherwise the people who actually run a project are locked out.
4. **Organisation repositories** need the GitHub `read:org` permission, asked only at enrolment.
   Today LTD asks for no permissions at all. Accept?
5. **Marathons** override every preference except "cannot build this one", as you asked. Astra argued
   for opt-in. Recommended: keep as is.
6. **Publishing packages** needs a legal answer before any commercial game. Until then: original or
   open-licensed code only.
