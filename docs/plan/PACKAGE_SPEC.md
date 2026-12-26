# Function packages (`ltd.tasks/1`)

A package lets a contributor match a function without the game. Prototype:
`poc/instant/ltd_task.py`. Items marked **(to build)** are not in the prototype.

## Who holds what

LTD never stores or serves function material. The project publishes it; LTD stores only the digest
and, per task, the fingerprint it already stores. This keeps storage cost and upload surface at zero
and leaves publication with the party that decides to publish.

**(to build)** Hosting: GitHub release assets with immutable per-revision names, one per unit. An
orphan branch keeps every old package in history, so it cannot be withdrawn properly.

## Format

Deterministic gzip of JSON, at most 8 MB.

```json
{
  "schema": "ltd.tasks/1",
  "compiler": "zig-cc-0.16.0",
  "flags": ["-target", "thumb-freestanding-eabi", "-O2", "-c"],
  "contexts": { "<sha256 prefix>": "shared declarations" },
  "tasks": [{
    "symbol": "name", "unit": "src/x.o", "size": 26, "context": "<key>",
    "fingerprint": "<sha256 of bytes, 32 hex>", "code": "<base64 function bytes>",
    "relocations": [[4, 10, "callee", 0]], "asm": ["0: ..."],
    "source": "src/x.c", "stub": "exact line to replace"
  }]
}
```

Only the function's own bytes, never the object, binary, assets or original source. Contexts are
shared by key, so headers are not repeated per task.

## Matching rule

A local match means: the function bytes are identical **and** the relocation list (offset, type,
symbol, addend) is identical. Bytes are not masked. A function that refers to unnamed local data
(string literals, jump tables, local rodata) is refused at export, because that data would have to be
compared too; it stays local-mode. **(to build)** compare such data.

The tool says "local match", never "verified". Credit still needs upstream CI and a merged pull
request.

## Contributor safety

The package comes from a stranger and is compiled on the contributor's computer.

- Compiler and options come from an allowlist in the CLI, never from the package alone.
- Context and candidate may include only `stdint.h`, `stddef.h`, `stdbool.h`; `#embed`, `#import`,
  `#pragma`, inline assembly, trigraphs and digraphs are refused.
- `apply` writes only a `.c` file inside the repository, and only if the stub line is unchanged.
- **(to build)** Pin the compiler by download checksum and run a known-answer compile before the
  first task.

A text filter is not a sandbox. The instruction still tells the agent to treat repository files as
untrusted.

## Toolkits: no installs for contributors

Decided by the Operator: no Docker, and nothing an ordinary user has to set up. A project names a
toolkit (compiler and helpers) as a download with a pinned SHA-256; the `ltd` command fetches it once
from the project's release. LTD hosts nothing. The publisher builds it, from source where the licence
requires. Shown to work for `agbcc` on Windows (`poc/demo`). **(to build)** the download step, macOS
and Linux builds, and a licence check per toolkit. A toolkit is a program from a stranger, so only
allowlisted digests may run.

## Eligibility and freshness

A function is instant-eligible only if: its compiler is freely downloadable and on the allowlist, it
references nothing unnamed, it has a replaceable stub, and the project opted in.

- **(to build)** Sync registers `package_digest` and an `instant` flag per task. The CLI refuses a
  package whose digest differs.
- A changed function gets a new fingerprint, which already invalidates old claims and attempts.

## Publishing

- Off by default. The config must say `publish_target_code: true`.
- Consent text: "This publishes small parts of the original compiled code. Contributors' AI tools will
  receive them. Turn it on only if you may do that."
- **(to build)** Run the project's build in one CI job without write permission; publish from a second
  job that runs no project code.

## Withdrawal

**(to build)** `POST /api/sync/revoke` by the project, or an admin action: clears the digest, marks
tasks not instant, releases their claims. The CLI checks the digest at claim time and deletes its
cached copy. Copies already downloaded cannot be recalled; say so to maintainers. Rights holders write
to the contact on the legal pages, which still needs a real address.

## Delivery

The package names the source file and stub. After a local match the CLI makes a shallow clone,
applies the change, runs the project's build where the contributor can, and opens the pull request
with the `LTD-Claim:` marker. Where the build needs the game, CI on the pull request is the check.
