# Design

**Idea.** A game cartridge's circuit board. Matched bytes are gold-plated contacts; bytes
left to decompile are bare pins. That pair (solid gold / thin line) is the only progress
encoding on the site, and it reads without colour. The word "left" in the headline is
drawn the same way. It should feel like hardware and machine code, not neon cyberpunk:
no glitch, scanlines, fake terminals, glow or invented hex.

**Surfaces** (`src/web/style.css`, tokens use `light-dark()`)
- Page: follows the theme. Visitors can override it in the footer.
- Board (green, both themes): upstream progress by anyone. All progress charts sit here.
- Slab (gold, dark ink): work credited through LTD, and the AI policy. Never mix the two totals.

**Type.** Anybody (wide) for display and figures, Instrument Sans for text, Sometype Mono
for bytes, code and chart labels. All OFL-1.1, latin subset, bundled by Vite.

**Charts** (`src/web/pins.tsx`)
- `Connector`: current share, snapped to whole contacts. Only 0% is empty, only 100% is full.
- `Timeline`: one pin per day, 30 to 90 days. A sync is a wide pin; days without one repeat
  the last reading as a narrower pin and the tooltip says so. Days still to come are faint,
  which is how a project with one reading stays honest and still looks deliberate.
- Never interpolate, pad or invent readings.

**Motion.** The headline resolves from its own ASCII bytes and counts down to what is left;
contacts plate from left to right; boards morph between list and project page (View
Transitions, where supported). All of it is off under `prefers-reduced-motion`.

**Match the bytes** (`pages/home.tsx`) uses real output of clang 22.1.8
`--target=thumbv4t-none-eabi -mthumb -O2`. Recompile before changing a round.

**Rules**
- CSP is `default-src 'self'`: no inline assets (`assetsInlineLimit: 0`), no `style=""` in raw
  HTML, no injected `<style>`. React's `style` prop is fine.
- Say what a thing is in plain words first; keep jargon for Docs.
- No badges, medals, XP or ranks. Model data stays "observations", ordered by sample size.
