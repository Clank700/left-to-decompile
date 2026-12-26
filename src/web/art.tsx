import { useState } from "react";
import type { Project } from "./api";

/** Small seeded generator, so a project always gets the same picture. */
function random(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const HALF = 6, ROWS = 12;
/** A mirrored creature made of bytes: 1 body, 2 shade, 3 light. Nothing from any game. */
function sprite(seed: string) {
  const r = random(seed);
  const on = Array.from({ length: ROWS }, (_, y) => Array.from({ length: HALF }, (_, x) =>
    r() < 1.08 - Math.hypot(x / HALF, (y - ROWS / 2 + 0.5) / (ROWS / 2)) * 0.82));
  const at = (y: number, x: number) => on[y]?.[x < 0 ? -1 - x : x] ?? false;
  // Fill pinholes and drop loose pixels, so it reads as one body.
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < HALF; x++) {
    const near = [at(y - 1, x), at(y + 1, x), at(y, x - 1), at(y, x + 1)].filter(Boolean).length;
    if (near === 4) on[y]![x] = true;
    if (near <= 1) on[y]![x] = false;
  }
  const eyeY = 3 + Math.floor(r() * 3), eyeX = 1 + Math.floor(r() * 2);
  const cells: [number, number, number][] = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < HALF; x++) {
    if (!on[y]![x] && !(y === eyeY && x === eyeX)) continue;
    const tone = y === eyeY && x === eyeX ? 3 : !at(y + 1, x) || r() < 0.2 ? 2 : 1;
    cells.push([HALF + x, y, tone], [HALF - 1 - x, y, tone]);
  }
  return cells;
}

const square = (x: number, y: number, s: number) => `M${x.toFixed(1)} ${y.toFixed(1)}h${s}v${s}h${-s}z`;

function Generated({ slug, family, kind }: { slug: string; family: string; kind: "cover" | "banner" }) {
  const wide = kind === "banner", [w, h] = wide ? [150, 50] : [60, 80];
  // Cyan to pink. Orange stays reserved for work done through this site. A franchise shares a hue.
  const hue = 195 + random(family)() * 155, r = random(`${slug}/${kind}`);
  const px = wide ? 3.4 : 4, ox = wide ? 70 : 6, oy = wide ? 4.5 : 13;
  const tones = ["", "", "", ""];
  for (const [x, y, tone] of sprite(slug)) tones[tone] += square(ox + x * px, oy + y * px, px * 0.86);
  // Loose bytes gather towards the creature.
  let loose = "", faint = "";
  for (let y = 0; y < h / px; y++) for (let x = 0; x < w / px; x++) {
    const near = wide ? 1 - Math.abs(x / (w / px) - 0.6) * 1.5 : y / (h / px);
    if (r() < near ** 2 * 0.5) (r() < 0.35 ? (loose += square(x * px, y * px + 0.8, px * 0.86)) : (faint += square(x * px, y * px + 0.8, px * 0.86)));
  }
  const c = (l: number, chroma: number, shift = 0) => `oklch(${l} ${chroma} ${hue + shift})`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" style={{ background: c(0.27, 0.095) }}>
      <path d={faint} fill={c(0.33, 0.12)} />
      <path d={loose} fill={c(0.43, 0.16)} />
      <path d={tones[2]} fill={c(0.62, 0.19, 18)} />
      <path d={tones[1]} fill={c(0.76, 0.15)} />
      <path d={tones[3]} fill={c(0.97, 0.03)} />
    </svg>
  );
}

/** The project's own approved picture, or a generated one until it has any. Decorative: the name is always next to it. */
export function Art({ project: p, kind = "cover", eager = false }: {
  project: Pick<Project, "slug" | "cover_url" | "banner_url"> & { franchise?: string | null }; kind?: "cover" | "banner"; eager?: boolean;
}) {
  const url = kind === "cover" ? p.cover_url : p.banner_url;
  const [bad, setBad] = useState<string>();
  const [w, h] = kind === "cover" ? [600, 800] : [1500, 500];
  return (
    <span className={`art ${kind}`}>
      {url && url !== bad ? <img src={url} alt="" width={w} height={h} loading={eager ? "eager" : "lazy"} decoding="async" onError={() => setBad(url)} />
        : <Generated slug={p.slug} family={p.franchise ?? p.slug} kind={kind} />}
    </span>
  );
}
