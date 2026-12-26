import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useApi, type Listed } from "./api";
import { Art } from "./art";
import { percent, tally } from "./ui";

interface Hit { key: string; name: string; note: string; href: string; project?: Listed }

const PAGES: [string, string, string][] = [
  ["Contribute", "Lend your AI to a project", "/contribute"], ["Projects", "Every listed game", "/projects"], ["Marathon", "24 hours on one game", "/marathon"],
  ["People", "Leaderboards", "/leaderboard"], ["Stats", "Totals and graphs", "/stats"], ["Models", "How AI models are doing", "/models"],
  ["Activity", "Latest matches", "/activity"], ["Your page", "Your matches, follows and settings", "/account"],
  ["Maintain", "Bring your project", "/maintain"], ["Docs", "How it works", "/docs"], ["Legal and privacy", "", "/legal"],
];
/** One box for games, consoles, series, people and pages. */
export default function Search({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [on, setOn] = useState(0);
  const [, navigate] = useLocation();
  const projects = useApi<{ projects: Listed[] }>("/api/projects").data?.projects ?? [];
  const people = useApi<{ leaderboard: { login: string }[] }>("/api/leaderboard").data?.leaderboard ?? [];
  useEffect(() => { dialog.current!.showModal(); }, []);

  const games = (n: number) => `${n} ${n === 1 ? "game" : "games"}`;
  const all: Hit[] = [
    ...projects.map((p) => ({ key: `p/${p.slug}`, name: p.name, note: `${p.platform}${p.stats ? `, ${percent(p.stats.matched_bytes, p.stats.total_bytes)}` : ""}`, href: `/projects/${p.slug}`, project: p })),
    ...tally(projects.map((p) => p.platform)).map((c) => ({ key: `c/${c.name}`, name: c.name, note: `Console, ${games(c.count)}`, href: `/projects?console=${encodeURIComponent(c.name)}` })),
    ...tally(projects.map((p) => p.franchise)).map((f) => ({ key: `f/${f.name}`, name: f.name, note: `Series, ${games(f.count)}`, href: `/projects?franchise=${encodeURIComponent(f.name)}` })),
    ...PAGES.map(([name, note, href]) => ({ key: href, name, note, href })),
    ...people.map((u) => ({ key: `u/${u.login}`, name: u.login, note: "Person", href: `/u/${u.login}` })),
  ];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const starts = (h: Hit) => (h.name.toLowerCase().startsWith(words[0] ?? "") ? 0 : 1);
  const hits = (words.length ? all.filter((h) => words.every((w) => `${h.name} ${h.note}`.toLowerCase().includes(w))).sort((a, b) => starts(a) - starts(b)) : all.filter((h) => !h.key.startsWith("u/"))).slice(0, 9);
  const at = Math.min(on, hits.length - 1);
  const go = (h?: Hit) => { if (h) { close(); navigate(h.href); } };

  return (
    <dialog ref={dialog} className="search" aria-label="Search" onClose={close} onClick={(e) => { if (e.target === dialog.current) close(); }}>
      <input type="search" role="combobox" aria-expanded="true" aria-controls="hits" aria-activedescendant={hits[at] && `hit-${at}`} aria-label="Search games, consoles, people and pages"
        placeholder="Games, consoles, people, pages" value={q} autoFocus autoComplete="off" onChange={(e) => { setQ(e.target.value); setOn(0); }}
        onKeyDown={(e) => {
          const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
          if (step && hits.length) { e.preventDefault(); setOn((at + step + hits.length) % hits.length); }
          // A search box would only empty itself on the first Escape.
          if (e.key === "Escape") { e.preventDefault(); close(); }
          if (e.key === "Enter") { e.preventDefault(); go(hits[at]); }
        }} />
      <ul id="hits" role="listbox" aria-label="Results">
        {hits.map((h, i) => (
          <li key={h.key} id={`hit-${i}`} role="option" aria-selected={i === at} onPointerMove={() => setOn(i)} onClick={() => go(h)}>
            {h.project ? <Art project={h.project} /> : <span className="blank" aria-hidden="true">{h.name[0]}</span>}
            <span><b>{h.name}</b><small>{h.note}</small></span>
          </li>
        ))}
      </ul>
      {!hits.length && <p className="empty">Nothing matches “{q}”.</p>}
    </dialog>
  );
}
