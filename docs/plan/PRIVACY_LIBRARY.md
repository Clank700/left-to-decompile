# Private game library

Design only; not built.

## Design

- A file on the contributor's own computer, `~/.ltd/library.json`: project slugs, and optionally the
  local path the agent should use. Never uploaded as a file. `ltd library add|remove|list`.
- No sync, no server table, no web form. The website asks only "Do you have the game?": "No game
  needed. Your AI gets one small piece and checks it on this computer." or "Uses your own copy. It
  stays on your computer."
- Without a library, contributors get instant tasks and nothing else is required.
- With one, the CLI adds matching slugs to the claim request's existing `projects` field. Paths and
  filenames are never sent.

## What LTD still learns

It cannot be zero. To reserve a function, the server must know the project, and a claim for a
game-required project implies the contributor probably has the game.

| Threat | Exposure | Control |
| --- | --- | --- |
| Public profile, per-project leaderboard, marathon list | **exists today**: profiles default to public and list projects | do not list game-required projects under a name unless the contributor turns it on per project |
| Maintainer view of submissions | maintainer sees who claimed in their project | unavoidable; say so before the first local claim |
| Public pull request in the upstream repository | permanent, public, outside LTD | say so plainly before the first local claim |
| Claim request body | list of owned slugs reaches the server | send one project at a time; never store or log the list |
| Claims table | records project per user | needed for credit; delete expired unused claims; removed with the account |
| Worker logs, analytics | request bodies could be logged | log no bodies; keep observability sampling without payloads |
| Agent provider | the model sees the local path and material | the contributor's own choice; keep paths out of prompts, the CLI resolves them |
| Shared or stolen computer | library file readable | ordinary file permissions; `ltd library clear` |

Ownership is never used for ads, activity feeds or recommendations shown to anyone else.

## Honest limit

"Nobody can ever tell which games you have" cannot be promised for someone who contributes to a
game-required project under their own GitHub account. The promise that can be kept: LTD never
publishes or shares a list of what you own, and never receives your files.
