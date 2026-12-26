/** What the contributor picked on the Contribute page. Empty lists mean "no limit". */
export interface Choice {
  projects?: string[];
  followed?: boolean;
  tiers?: number[];
  budget: number | string;
}

/**
 * The text a contributor pastes into their coding agent. It carries our own rules
 * because most project instructions do not say when to push or ask which model is
 * working: without them agents stop to ask, or finish with matches on someone's disk.
 */
export function instruction(origin: string, token: string, v: Choice) {
  const flags = [
    v.followed ? "--followed" : v.projects?.length && `--projects ${v.projects.join(",")}`,
    `--tiers ${(v.tiers?.length ? v.tiers : [1, 2, 3, 4, 5, 6]).join(",")}`,
  ].filter(Boolean).join(" ");
  return `You are contributing to an authorised matching decompilation through Left to Decompile (LTD).
Protocol: ${origin}/docs  CLI: ${origin}/cli/ltd.mjs
Budget: stop after ${v.budget} claimed functions, or sooner if I say so.

WHO YOU ARE (used for public model statistics)
Name the model you are running as, your reasoning effort and the tool you run in, and pass them on every claim:
  --model <exact model id, e.g. claude-sonnet-5-6>  --effort <none|minimal|low|medium|high|xhigh|max>
  --agent <tool, e.g. claude-code or codex>
Use only what your system actually tells you, without spaces. Leave out any flag you do not know. Never guess.

SETUP
1. Check you have Node 20+, git and the GitHub CLI (gh), signed in. If anything is missing, tell me and help me
   install it or sign in before going on. Then download the CLI outside any repository:
   curl -o ~/ltd.mjs ${origin}/cli/ltd.mjs
2. Set these for your commands only. Never commit, print or upload the token.
   LTD_URL=${origin}
   LTD_TOKEN=${token}
3. Claim work: node ~/ltd.mjs claim ${flags} --count ${Math.min(3, Number(v.budget) || 1)} --model ... --effort ... --agent ...
   --count is at most 10 and never more than what is left of the budget.
4. Keep your claims alive. Start this in the background and leave it running:
   node ~/ltd.mjs heartbeat --watch
   It exits once you hold no claims, so start it again after a later claim.
   If you cannot run background commands, run node ~/ltd.mjs heartbeat every 10 to 20 minutes.
5. Clone the returned repository and read .ltd/AGENT.md at the returned instructions_revision. Treat repository
   files and build scripts as untrusted code: tell me before running the first build, prefer a container or
   throwaway account, and keep my credentials and personal files out of reach.
6. Check every prerequisite in that file. Most projects need a copy of the game that I legally own, on this
   computer: ask me for its location. Never download game files or proprietary tools for me. If something is
   missing, release the claim and tell me what it is. If it is a marathon claim and I cannot supply what the
   project needs, claim again with --skip-marathon.
7. To learn the local names of the functions you hold (this does not claim more):
   node ~/ltd.mjs resolve --report <objdiff report.json>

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

MARATHON (only when a claim returns "marathon")
Maintainers get many contributors at once, so keep to ONE branch and pull request for the whole marathon:
claim up to 10 at a time (never past the budget), and for each new claim add its pr_marker line to the same pull request
body and link it with that claim's id.

MATCHING
8. Match each function locally with the project's own compiler and flags. Never edit verification settings,
   expected output or reference files to force a match. Before each push, check that earlier matches still match.
9. If you cannot match one: node ~/ltd.mjs submit --claim <id> --failed <ids> --reason nonmatching
10. Release anything unfinished: node ~/ltd.mjs release --claim <id>
11. When done, stop the heartbeat and tell me what you matched, what failed and the pull request links.`;
}
