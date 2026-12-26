import { useEffect, useRef } from "react";
import { feel } from "./feel";
import { reducedMotion } from "./ui";

/** Stable pseudo-random value in 0..1 for a cell, so a field never reshuffles. */
const noise = (n: number) => {
  let x = Math.imul(n + 1, 0x9e3779b1);
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  return ((x ^ (x >>> 13)) >>> 0) / 2 ** 32;
};

/**
 * Bytes as squares. Filled squares are matched, small dots are left, and the edge
 * between them dissolves. Counts are exact to the square; the position of a square
 * carries no meaning. With `exact`, small projects get one square per byte. A `live`
 * field can be brushed and pressed; that is only for fun and never changes a count.
 */
export function Field({ total, matched, ltd = 0, pitch = 10, exact = false, rise = false, live = false, label, onScale }: {
  total: number; matched: number; ltd?: number; pitch?: number; exact?: boolean; rise?: boolean; live?: boolean; label: string;
  onScale?: (bytesPerSquare: number) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scale = useRef(onScale);
  scale.current = onScale;

  useEffect(() => {
    const EXACT = 2500; // more squares than this cost frames and stop being countable anyway
    const canvas = ref.current!, ctx = canvas.getContext("2d")!;
    const still = reducedMotion();
    let cols = 0, rows = 0, size = pitch, count = 0, lit = 0, credited = 0;
    let rank = new Uint32Array(0);
    let colours: Record<string, string> = {};
    let frame = 0, born = 0, visible = false, last = 0, touched = 0;
    const pointer = { x: -1e4, y: -1e4, power: 0, over: false, cell: -1 };
    let waves: { x: number; y: number; t: number }[] = [];

    const layout = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
      if (!w || !h) return;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      size = pitch;
      if (exact && total > 0 && total <= EXACT) {
        size = Math.sqrt((w * h) / total);
        while (Math.floor(w / size) * Math.floor(h / size) < total) size -= 0.1;
      }
      cols = Math.max(1, Math.floor(w / size));
      rows = Math.max(1, Math.floor(h / size));
      count = exact && total > 0 && total <= EXACT ? total : cols * rows;
      const share = (n: number) => (n <= 0 || !total ? 0 : n >= total ? count : Math.min(count - 1, Math.max(1, Math.round((count * n) / total))));
      lit = share(matched);
      credited = Math.min(lit, share(ltd));
      scale.current?.(total / count);
      // Order squares along the fill direction with noise, which makes the edge dissolve.
      const spread = 0.34;
      const keys = Array.from({ length: count }, (_, i) => {
        const along = rise ? Math.floor(i / cols) / rows : (i % cols) / cols;
        return [along + (noise(i) - 0.5) * spread, i] as const;
      }).sort((a, b) => a[0] - b[0]);
      rank = new Uint32Array(count);
      keys.forEach(([, i], r) => (rank[i] = r));
    };

    const paint = (t: number, done = false) => {
      const age = still || done ? 1 : Math.min(1, (t - born) / (live ? 1500 : 900));
      const front = age === 1 ? lit : lit * (1 - (1 - age) ** 3);
      ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
      const ox = rise ? canvas.clientWidth - cols * size : 0, oy = (canvas.clientHeight - rows * size) * (rise ? 1 : 0.5);
      const block = size * 0.76, dot = Math.max(1.5, size * 0.14), radius = Math.min(4, block * 0.24);
      for (let i = 0; i < count; i++) {
        const x = ox + (i % cols) * size + size / 2, row = Math.floor(i / cols), r = rank[i]!;
        // Rising fields count from the floor up, so a part-filled row sits on top.
        let y = oy + (rise ? rows - 1 - row : row) * size + size / 2;
        const near = pointer.power && Math.max(0, 1 - Math.hypot(x - pointer.x, y - pointer.y) / (size * 5)) * pointer.power;
        let glow = near;
        for (const w of waves) {
          const age = (t - w.t) / 1000, band = Math.hypot(x - w.x, y - w.y) - age * 620;
          const hit = Math.max(0, 1 - Math.abs(band) / (size * 3)) * Math.max(0, 1 - age / 1.1);
          glow = Math.max(glow, hit);
          y -= hit * size * 0.45;
        }
        if (r < front) {
          const fresh = age < 1 ? Math.max(0, 1 - (front - r) / (lit * 0.12 + 1)) : 0;
          ctx.fillStyle = r >= lit - credited ? colours.ltd! : colours.matched!;
          const breathe = live && !still ? 0.07 * Math.sin(t / 900 + noise(i + 7) * 40) : 0;
          ctx.globalAlpha = Math.min(1, 0.66 + noise(i + 31) * 0.27 + breathe + glow);
          const s = block * (1 + glow * 0.22);
          ctx.beginPath();
          ctx.roundRect(x - s / 2, y - s / 2, s, s, radius);
          ctx.fill();
          if (fresh || glow) {
            ctx.globalAlpha = Math.max(fresh, glow * 0.5);
            ctx.fillStyle = colours.bright!;
            ctx.fill();
          }
        } else {
          const s = dot * (1 + glow * 2.2);
          ctx.globalAlpha = 0.75 + glow * 0.25;
          ctx.fillStyle = colours.left!;
          ctx.beginPath();
          ctx.roundRect(x - s, y - s, s * 2, s * 2, s * 0.6);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      return age < 1;
    };

    const tick = (t: number) => {
      frame = 0;
      if (!visible) return;
      born ||= t;
      touched ||= t;
      if (pointer.over) touched = t;
      pointer.power += ((pointer.over ? 1 : 0) - pointer.power) * 0.14;
      if (pointer.power < 0.01) pointer.power = 0;
      waves = waves.filter((w) => t - w.t < 1100);
      const busy = t - born < 1600 || pointer.power > 0 || waves.length > 0;
      // The slow shimmer needs far fewer frames than the entrance or the pointer.
      if (busy || t - last > 66) {
        paint(t);
        last = t;
      }
      // The shimmer rests after a few idle seconds, so an open page stops costing battery.
      if (!still && (busy || (live && t - touched < 8000))) frame = requestAnimationFrame(tick);
    };
    const wake = () => { if (!frame) frame = requestAnimationFrame(tick); };
    /** Any sign of life ends the rest. Without it a rested field ignores even a press. */
    const rouse = () => { touched = 0; wake(); };
    const theme = () => {
      const css = getComputedStyle(canvas);
      for (const k of ["matched", "ltd", "left", "bright"]) colours[k] = css.getPropertyValue(`--field-${k}`).trim();
      last = 0;
      rouse();
    };

    const resize = new ResizeObserver(() => {
      layout();
      const box = canvas.getBoundingClientRect(), near = box.top < innerHeight && box.bottom > 0;
      if (visible) paint(performance.now());
      // Sizing a canvas empties it. Off screen, draw the finished field so it is never blank.
      else if (born || !near) paint(0, true);
    });
    const seen = new IntersectionObserver(([e]) => { visible = e!.isIntersecting; if (visible) rouse(); });
    const themed = new MutationObserver(theme);
    const move = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      Object.assign(pointer, { x: e.clientX - box.left, y: e.clientY - box.top, over: true });
      const cell = Math.floor(pointer.x / (size * 1.5)) + 1000 * Math.floor(pointer.y / (size * 1.5));
      if (cell !== pointer.cell) feel.brush(1 - pointer.y / box.height);
      pointer.cell = cell;
    };
    const down = (e: PointerEvent) => {
      move(e);
      waves.push({ x: pointer.x, y: pointer.y, t: performance.now() });
      feel.press();
    };
    const leave = () => { pointer.over = false; };
    const lift = (e: PointerEvent) => { if (e.pointerType !== "mouse") leave(); };
    layout();
    theme();
    resize.observe(canvas);
    seen.observe(canvas);
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const signs = ["pointermove", "pointerdown", "keydown", "scroll", "focus"] as const;
    if (live && !still) {
      signs.forEach((s) => addEventListener(s, rouse, { passive: true }));
      document.addEventListener("visibilitychange", rouse);
      canvas.addEventListener("pointermove", move);
      canvas.addEventListener("pointerdown", down);
      canvas.addEventListener("pointerleave", leave);
      canvas.addEventListener("pointercancel", leave);
      canvas.addEventListener("pointerup", lift);
    }
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      seen.disconnect();
      themed.disconnect();
      signs.forEach((s) => removeEventListener(s, rouse));
      document.removeEventListener("visibilitychange", rouse);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("pointercancel", leave);
      canvas.removeEventListener("pointerup", lift);
    };
  }, [total, matched, ltd, pitch, exact, rise, live]);

  return <canvas ref={ref} className={live ? "field live" : "field"} role="img" aria-label={label} />;
}
