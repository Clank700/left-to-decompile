# Maintainer integration

Design only; none of this is built. Current behaviour is in `integration/ONBOARDING.md`.

## Flow

Three steps a maintainer sees: confirm you own it, review one pull request, choose how many pull
requests you can handle.

1. Sign in with GitHub, pick a repository.
2. Copy one prompt into your coding agent. It adds `.ltd/` (manifest, exporter, workflow, agent
   notes), generates the manifest from the repository's existing objdiff setup and opens a pull
   request.
3. Review and merge. The first sync validates and lists the project for approval.

Wording on the page: "You approve every change. LTD cannot merge. Pause any time."

## Ownership

| Repository | Who may enrol | Check |
| --- | --- | --- |
| Personal | the owner | `repo.owner.id` equals the signed-in user's GitHub id. No extra permission. |
| Organisation | an organisation owner | membership role `admin`, needs `read:org`, asked only here. |

Admin, maintain or write access is not ownership. Today LTD accepts `permissions.admin`, so this is
stricter than what is live. Recommended addition: the owner can name maintainers who then manage the
project.

Binding and change:

- Bind the numeric repository id and owner id. One project per repository id and target.
- CI sync tokens (OIDC) carry `repository_id` and `repository_owner_id`. A different owner id
  suspends the project and revokes its sync tokens until the new owner confirms. Renames keep the id.
- Manual sync tokens bypass this, so revoke them on any ownership check failure and recheck
  ownership at each settings change and token issue.
- A transfer is only noticed at the next sync or check. A deleted repository goes stale and is
  paused after a period without sync.
- Forks and mirrors of an enrolled repository need admin review.

## Delivery policy and backpressure

In `.ltd/manifest.toml`, asked at enrolment as "How many LTD pull requests can you review at once?"

```toml
[delivery]
max_open_prs = 3        # default
max_functions_per_pr = 10
batch_by = "unit"       # or "none"
push = "each_match"     # or "when_batch_done"
ai_disclosure = "required"
exclude_paths = []
```

Server rule: stop allocating for a project when reported-but-unmerged pull requests reach
`max_open_prs`, or unreviewed functions reach `max_open_prs * max_functions_per_pr`. That is one
indexed count inside the existing allocation statement. Contributors see "this project is waiting for
its maintainers", and are offered another.

The instruction keeps "push every match" as the default; the policy changes it only where a project
says so. States shown to contributors: *Matches on your computer*, then *Waiting for the project*,
then *Accepted*.

Not controllable by LTD: review quality rules, CI minutes and merge decisions stay with the project.

## Existing projects: migration

Nothing breaks; every step is additive.

| Change | Existing projects |
| --- | --- |
| `[delivery]` section | optional; defaults apply |
| Owner id stored | filled at the next sync; no action |
| Stricter ownership | applies to new enrolments; current maintainers keep theirs |
| Packages and `instant` flag | off unless enabled |
| Database | a new migration `0003_*`; `0001` and `0002` are not edited |
| CLI | `claim`, `submit`, `pr`, `release` stay; `ltd work/check/deliver` are added |

The only enrolled repository is our `ltd-fixture`, so migration risk is currently nil.
