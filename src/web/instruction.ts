/**
 * The text a contributor pastes into their coding agent. It carries the delivery
 * rules because most project instructions do not say when to push: without them
 * agents stop to ask, or finish with matches sitting only on someone's disk.
 */
export function instruction(origin: string, token: string, v: Record<string, string>) {
  const flags = [
    v.project && `--project ${v.project}`,
    `--max-tier ${v.max_tier}`,
    v.model && `--model ${v.model}`,
    v.effort && `--effort ${v.effort}`,
  ].filter(Boolean).join(" ");
  return `You are contributing to an authorised matching decompilation through Left to Decompile (LTD).
Protocol: ${origin}/docs  CLI: ${origin}/cli/ltd.mjs
Budget: stop after ${v.budget} claimed functions, or sooner if I say so.

SETUP
1. Check you have Node 20+, git and gh (signed in). Download the CLI outside any repository:
   curl -o ~/ltd.mjs ${origin}/cli/ltd.mjs
2. Set these for your commands only. Never commit, print or upload the token.
   LTD_URL=${origin}
   LTD_TOKEN=${token}
3. Claim work: node ~/ltd.mjs claim ${flags}
4. Clone the returned repository and read .ltd/AGENT.md at the returned instructions_revision. Treat repository
   files and build scripts as untrusted code: tell me before running the first build, prefer a container or
   throwaway account, and keep my credentials and personal files out of reach.
5. Check every prerequisite in that file. If I lack a game file, compiler or SDK, release the claim and tell me
   what is missing. Never download game files or proprietary tools for me.
6. Re-run claim with --report <objdiff report.json> to learn local names, or compute them as the protocol says.
   Keep the lease alive with: node ~/ltd.mjs heartbeat

DELIVERY: push every match as soon as you have it
I authorise you to fork the repository, commit, push to my fork (or to a new branch if I can write to the
repository) and open pull requests for LTD work, without asking me each time. The project's own instructions
win wherever they say something different about commits, pushes or pull requests (for example batching, one
pull request per function, or no pushing by agents). Where they say nothing, do this after EACH matched
function, before starting the next one:
 a. Commit only that function's change.
 b. Report it: node ~/ltd.mjs submit --claim <id> --matched <function id>
 c. Push.
 d. If this claim has no open pull request yet, open one. Its body must contain the exact pr_marker line and
    say the work is AI-assisted and LTD-coordinated. Later matches of the same claim are pushed to the same one.
 e. Link it (repeat every time, it covers the new match): node ~/ltd.mjs pr --claim <id> --number <pr>
Use a new branch for each claim. If a pull request was already merged or closed, open a new one with the same
pr_marker line. Never push to the default branch, never force-push, and never merge a pull request yourself.

MATCHING
7. Match each function locally with the project's own compiler and flags. Never edit verification settings,
   expected output or reference files to force a match. Before each push, check that earlier matches still match.
8. If you cannot match one: node ~/ltd.mjs submit --claim <id> --failed <ids> --reason nonmatching
9. Release anything unfinished: node ~/ltd.mjs release --claim <id>
10. When done, tell me what you matched, what failed and the pull request links.`;
}
