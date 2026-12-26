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

**Feel** (`feel.ts`)
- Sounds are synthesised in Web Audio: soft mallet taps in a pentatonic scale, no files.
  They play only when the visitor touches the field, plays the byte game or copies
  something. Vibration follows the same moments on touch devices that support it.
- One header switch turns both off and is remembered.
- Motion: fields fill and lines draw when first seen; pressing the field sends a ripple;
  bytes land with a small bounce, wrong ones knock; cards morph into project pages.
  `prefers-reduced-motion` turns all of it off.

**Speed.** No chart, animation or audio library. Canvas work stops off screen and drops to
about 15 frames a second when idle. Docs, Maintain and Admin load on demand.

**Byte game** (`pages/home.tsx`) uses real output of clang 22.1.8
`--target=thumbv7m-none-eabi -mthumb -O2`. Recompile before changing a round.

**Rules**
- CSP is `default-src 'self'`: no inline assets, no `style=""` in raw HTML, no injected
  `<style>`. React's `style` prop is fine.
- No badges, medals, XP or ranks. Model data stays "observations", ordered by sample size.
