# Local role play

The real LTD app on your own computer with GitHub faked, plus a private practice copy of
`jellees/bkgr` (Game Boy Advance, compiler `agbcc`). Nothing is published, and no game is needed.

## What a contributor needs

Windows, Node 20+, git and their AI agent. **No Docker, Python, game or compiler install.** The
compiler, assembler and preprocessor are four small programs (about 5 MB) that come with the project
in `.ltd/toolkit`. macOS and Linux builds do not exist yet.

The maintainer side of this demo still uses Python for `.ltd/export.py`, which in a real project runs
in its CI.

## Set up once

```
git clone --depth 1 https://github.com/jellees/bkgr .ltd-local/demo/bkgr
node poc/demo/make_sandbox.mjs .ltd-local/demo/bkgr .ltd-local/demo/toolkit .ltd-local/demo/sandbox
powershell -File poc/demo/start.ps1 -Reset
```

`.ltd-local/demo/toolkit` is built once from source with `poc/demo/toolkit.Dockerfile` (copy it to
`/out` in the image). That is a publisher's job, such as a CI run; contributors only receive the
result. It reproduces the container compiler's output for all 661 functions.

## Maintainer

1. Open <http://localhost:8787/maintain>, sign in, choose **maintainer**.
2. Pick the repository `demo/bkgr-sandbox`. Set the address to `bkgr-sandbox`, the version to "Something else": `gba`,
   choose a compiler and "A community decompilation".
3. Open "My build needs the game", press **Make a token**, then in `.ltd-local/demo/sandbox` run:
   ```
   $env:LTD_SYNC_TOKEN = "paste it here"
   node .ltd/check.mjs
   python .ltd/export.py
   ```
   (The files are already there, so skip the message for your AI. The checklist cannot see them, which is fine.)
4. Reload, press **Ask to be listed**.
5. Open <http://localhost:8787/admin> and approve.

To see that outsiders cannot add it, sign in as **contributor** first and try to register.

## Contributor

1. In a private browser window open <http://localhost:8787/contribute> and choose **contributor**.
2. Copy the instruction into your AI agent and add one line: `This is a local sandbox: never push or
   open a pull request.`

No pull request exists here, so nothing is credited on its own. As the maintainer you can accept a
reported match by hand on the Maintain page.

## What this does and does not test

- Tests: enrolment, sync, approval, claiming, local matching, reporting.
- The 12 practice functions were blanked from already matched code whose answers are public
  upstream, so matching them says little about a model's ability.
- The other 14 open functions are unmatched upstream and hard.
- Not tested: pull requests, merge and credit; real GitHub sign-in.

Start again: `start.ps1 -Reset` empties the site. Delete `.ltd-local/demo/sandbox` and rerun
`make_sandbox.mjs` to restore the code.
