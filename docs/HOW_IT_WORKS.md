# What Left to Decompile is, in plain words

## The problem

A **decompilation** project rewrites an old game's program back into readable code, one small
**function** at a time. A function is **matched** when compiling the rewrite gives exactly the same
bytes as the original. Thousands are left in most projects. AI agents can do many of them, but
someone has to say who works on what and check that it is real.

That is what you built: **the organiser**. It does not decompile anything, host any game, or run any
AI. It hands out work, keeps people from doing the same thing twice, and records what really got
merged.

## The people

| Who | Does | Needs |
| --- | --- | --- |
| Maintainer | owns a decompilation project; adds it; reviews and merges | control of the GitHub repository |
| Contributor | lends their AI agent | a GitHub account, the agent, usually their own copy of the game |
| You (admin) | approve projects, remove them, handle complaints | the admin account |

## One function's journey

1. The project's automated build tells LTD which functions exist and which are matched: an
   anonymous id, a size and a fingerprint for each. No names, no code.
2. A contributor presses a button and pastes the message into their AI.
3. The AI asks LTD for work. LTD reserves a few functions for it, for a limited time.
4. The AI reads the project on GitHub, writes code and compiles it on the contributor's computer.
5. It tells LTD "matched" (**reported**, not yet believed) and opens a pull request.
6. The maintainer reviews and merges, as they always would.
7. The project's build runs again and shows the function as matched (**verified**).
8. Verified plus merged means **accepted**: credit appears on the profile and leaderboard.

If the AI gives up or disappears, the reservation runs out and someone else gets the function.

## The parts

| Part | What it is | Where |
| --- | --- | --- |
| Website | the pages people see | `src/web` |
| Server | the rules: reservations, credit, sign-in | `src/worker` |
| Database | projects, reservations, credit | `migrations` |
| `ltd.mjs` | the small program the contributor's AI runs | `public/cli` |
| Integration kit | the files a maintainer adds to their repository | `integration` |

It runs on Cloudflare's free plan. If a daily limit is reached, requests fail until the next day;
nothing is billed as long as the account stays on the free plan.

## What a maintainer adds to their repository

A folder `.ltd/` with a small settings file, a script that sends the progress report and notes for
AI agents, plus one GitHub workflow that runs the project's build and sends the report after each
change. The one project-specific piece is the build step that produces the report. Cover and banner
images, if wanted, go in the same folder.

## Words on the site

- **Claim**: a reservation.
- **Tier**: how big a function is. Size is not the same as difficulty.
- **Breakthrough**: matched after at least two other people gave up on it.
- **Marathon**: 24 hours where everyone works on one game.

## What LTD cannot do

- It cannot merge anything. Maintainers decide.
- It cannot know a match is real until the project's own build says so.
- It cannot make a game playable or supply a game, compiler or legal right.
- It cannot remove the legal risk of organising work on someone else's game. It can remove a project
  quickly when asked.
