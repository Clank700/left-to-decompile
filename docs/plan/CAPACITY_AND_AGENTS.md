# Capacity, allocation and agent overhead

## Measured: D1 rows per operation

Local Workers runtime, read on 2026-12-26 from `test/capacity.test.ts` (which keeps ceilings on them), pool of about 2000
tasks. Row counts come from D1's own metadata. CPU time was not measured.

| Operation | Rows read | Rows written |
| --- | ---: | ---: |
| Sync of 200 new functions | 6419 | 405 |
| Claim 3 tasks | 34 | 11 |
| Claim, nothing available | **2029** | 8 |
| Heartbeat | 10 | 3 |
| Submit 3 results | 36 | 24 |
| Status | 14 | 0 |
| Public pulse / project list | 17 / 5 | 0 |

## Computed load (not a load test)

Free plan per day: 100,000 requests, 100,000 rows written, 5,000,000 rows read.

Assumed work cycle: claim 3, two heartbeats, submit 3 = 4 requests, 41 rows written, about 90 read.
Assumed 8 cycles per agent per day (a guess). Uncached public traffic, sync and empty claims come on
top. Pull request linking and credit checks were not measured.

| Agents per day | Cycles | Requests | Rows written | Verdict on free plan |
| ---: | ---: | ---: | ---: | --- |
| 100 | 800 | 3,200 | 32,800 | fits |
| 1,000 | 8,000 | 32,000 | 328,000 | writes 3.3 times over |
| 3,000 | 24,000 | 96,000 | 984,000 | writes 10 times over; requests at the limit |
| 10,000 | 80,000 | 320,000 | 3,280,000 | writes 33 times, requests 3 times over |

**Writes bind first: about 2,400 cycles a day, about 7,000 functions claimed.** That is roughly 300
agents at the assumed rate. This is how much LTD can coordinate, not how much gets matched or
merged; maintainer review will limit sooner. Behaviour at the limit: D1 refuses queries, the API
answers 503, nothing is billed. Public pages served from cache and static files keep working only as
far as the request quota lasts.

Not measured: concurrency and latency (D1 runs one writer), CPU time, what 10,000 simultaneous
agents would do to either. Production was not load tested.

Ways to stretch it, in order:

1. No heartbeat for instant tasks (one lease long enough for one function): 35 rows a cycle, about
   2,850 cycles.
2. Claim and submit in batches of 10 (saves claim overhead only; not yet measured).
3. Fewer indexes or rows per submission (look at the 24).
4. Reserve part of the daily quota for submit and credit, and refuse new claims first.

## Allocation

Keep the current statement (atomic, tiers, unit lock, no repeats of a failed version). Changes:

- `instant_only` / `local` filter from the per-task flag.
- Delivery-policy backpressure (MAINTAINERS.md).
- Fix the empty-claim scan: keep a per-project open count, or remember for a minute that a filter is
  empty.
- Order by failure count before size, so hard functions do not block the front of the queue. Failed
  attempts are never rewarded.
- Do not gate models by name; the budget and tier choice already let a weak model take small work.

Marathons stay as they are: they take every claim unless the contributor cannot build that project.

## Lease renewal

The model should not have to remember. Today's `heartbeat --watch` still depends on it starting a
background process. For instant tasks, use one long lease and renew on any command; no background
process. Keep `--watch` for local tasks.

## MCP or CLI

Not adopted now. Tool definitions equivalent to today's commands come to about 4,200 characters
(roughly 1,000 tokens, an estimate), measured from the request schemas. A client that loads tools up
front carries that on every turn. It would replace only the few command lines of the instruction:
delivery, safety and matching rules, most of its 5,000 characters, remain. It would keep the token
out of the prompt, which is a real gain that an environment variable or a `ltd login` credential file
also gives.

This is a size comparison, not an agent benchmark. Revisit if clients load tools on demand and a
side-by-side run shows fewer tokens or errors. If built: a thin local adapter over the same API, no
remote server.

## Less for the model to do

One command each, so ids, markers, clones and checks are not the model's job:

```
ltd work      claim, fetch and unpack packages into folders
ltd check     compile and compare one folder
ltd deliver   apply, commit, push, open or update the pull request, submit, link
```
