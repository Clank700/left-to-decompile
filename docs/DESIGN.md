# Design

**Who it is for.** Someone who likes old games, has an AI assistant and knows nothing about
decompilation. Home, project cards and Contribute use everyday words ("rebuilt", "piece",
"your AI"). Project details, Maintain and Docs may use the real terms.

**Idea.** Every byte is a square. Filled squares are rebuilt, small dots are still missing,
and the edge between them dissolves. The same field is the hero, the strip on each card, the
stats banner and, reduced to nine cells, the logo.

**Look.** Near-black (or cool white), one electric blue, Geist and Geist Mono (OFL-1.1,
bundled). Orange means exactly one thing: work credited through LTD. No glitch, scanlines,
neon glow, fake terminals or invented hex. The theme follows the system until the visitor
uses the header switch.

**Data** (`field.tsx`, `charts.tsx`)
- Field counts are exact to the square; small projects get one square per byte. Square
  positions carry no meaning, and playing with the field never changes a count.
- 0% is the only empty field and 100% the only full one.
- Progress lines run from the first reading over at least 30 days. A dashed tail means no
  newer reading. Never interpolate beyond, pad or invent readings.
- Upstream totals and LTD credit are always shown separately.

**Pictures** (`art.tsx`)
- A project shows its own cover (3:4) and banner (3:1) once an admin approved them. Until
  then, or if a file fails to load, it gets a generated creature made of bytes, always the
  same for the same slug. Games in one franchise share a hue. Orange hues are never used.
- Never add stock or real game art to stand in for a missing picture.

**Your own run is loud** (`run.tsx`, `run-panel.tsx`, `run.css`)
- After "Copy my message", Contribute becomes the run: waiting, connected, pieces held, each
  match landing full width with a thud, then the end. The header shows it on every other page.
- Every state comes from the contributor's own claims and submissions (`/api/me/run`). LTD only
  knows ids and sizes, so pieces are drawn from their size. The light passing over a held piece
  means its claim is alive; it is never progress. A failure is not announced as anything else.
- Always keep three levels apart: reported by your AI (hollow), matched in the project's build
  (half), accepted by the maintainer (solid).
- Refresh: 15 s while waiting for the first ten minutes, then 30 s; 2 min after ten minutes
  without input; none after two hours, in a hidden tab, or once the run has ended.

**Everyone else is quiet** (`live.tsx`, `useLive` in `api.ts`)
- The header line shows one total from `/api/pulse`, every five minutes. It must read the same
  with three AIs or three thousand: no names, no single matches, no motion, no sound.
- Other live data refreshes at most once a minute, only in a visible tab, and stops after ten
  minutes without input. Countdowns run in the browser. The free plan pays for every request.
- Marathon states come from the server, but a passed deadline moves the page on at once.
  "Paused" and "no playable game" get plain words and no countdown.

**What it adds up to** (`impact.tsx`)
- Personal and profile pages chart accepted bytes only, as a line that steps when something was
  accepted and stays flat in between. Each game shows the person's squares in orange among all of
  its squares. Work that later stopped matching leaves the share but stays in the history.

**Maintain**
- Credit is automatic, so the queue says nothing needs a click, shows one row per pull request
  and keeps accepting by hand folded away. Rejecting more than one at a time asks twice.
- LTD takes no uploads. The Pictures card links to GitHub's own upload page for `.ltd/`.

**Finding things**
- One search box (`/` or Ctrl+K) for games, consoles, series, people and pages.
- Filters, time spans and rankings live in the address (`useQuery`), so views can be shared.
- Project cards are full-width rows, one per row and under 200 px tall. Each is one link with a
  heart and a Help button; wide screens add the summary, byte figures and a graph scale.
- Milestones are plain facts with the date they were reached, next to the following step.

**Feel** (`feel.ts`)
- Sounds are synthesised in Web Audio: soft mallet taps in a pentatonic scale, no files.
  They play only when the visitor touches the field, plays the byte game or copies
  something, or when their own AI connects, reports or gets a match accepted. Vibration follows the same moments on touch devices that support it.
- One header switch turns both off and is remembered.
- Motion: fields fill and lines draw when first seen; pressing the field sends a ripple;
  bytes land with a small bounce, wrong ones knock; cards morph into project pages.
  `prefers-reduced-motion` turns all of it off.

**Speed.** No chart, animation or audio library. Canvas work stops off screen and drops to
about 15 frames a second when idle. Only Home, Projects and Contribute are in
the first download; `tools/budget.mjs` guards its size.

**Byte game** (`pages/home.tsx`) uses real output of clang 22.1.8
`--target=thumbv7m-none-eabi -mthumb -O2`. Recompile before changing a round.

**Rules**
- CSP is `default-src 'self'`: no inline assets, no `style=""` in raw HTML, no injected
  `<style>`. React's `style` prop is fine.
- The heading bytes show either a letter or a number from one switch (`Byte` in `home.tsx`).
  Do not animate the two separately: that is how they once overlapped.
- No badges, medals, XP or ranks. Model data stays "observations", ordered by sample size.
