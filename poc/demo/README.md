# Local role play

The real LTD app on your own computer with GitHub faked, plus a private practice copy of
`jellees/bkgr` (Game Boy Advance, compiler `agbcc`). Nothing is published, and no game is needed.

## Set up once

Docker Desktop must be running.

```
git clone --depth 1 https://github.com/jellees/bkgr .ltd-local/demo/bkgr
docker build -t ltd-agbcc .ltd-local/demo/image     # Dockerfile below
python poc/demo/make_sandbox.py .ltd-local/demo/bkgr .ltd-local/demo/sandbox
powershell -File poc/demo/start.ps1 -Reset
```

`.ltd-local/demo/image/Dockerfile`: Debian with `build-essential git binutils-arm-none-eabi python3`,
building `jiangzhengwenjz/agbcc` branch `new_newlib_pret` (tested at `59b966ed`).

## Maintainer

1. Open <http://localhost:8787/maintain>, sign in, choose **maintainer**.
2. Register: repository `demo/bkgr-sandbox`, short ID `bkgr-sandbox`, target `gba`; the rest is free text.
3. Press **Create sync token**, then in `.ltd-local/demo/sandbox` run:
   ```
   $env:LTD_SYNC_TOKEN = "paste it here"
   python .ltd/check.py
   python .ltd/export.py
   ```
   (The integration files are already there, so skip the "Add the integration" prompt.)
4. Reload, press **Submit for approval**.
5. Open <http://localhost:8787/admin> and approve. Pick "authorised"; this is pretend data.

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
`make_sandbox.py` to restore the code.
