import { lazy, StrictMode, Suspense, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Link, Route, Router, Switch, useLocation, type AroundNavHandler } from "wouter";
import { Contribute } from "./pages/contribute";
import { Home } from "./pages/home";
import { ProjectPage, Projects } from "./pages/projects";
import { feel } from "./feel";
import { Live } from "./live";
import { SessionProvider, useSession } from "./session";
import { CopyMail, Load, Mail, OnX, OurCode, reducedMotion, removal, useTitle } from "./ui";
import "./style.css";

// Occasional pages stay out of the first download.
const Account = lazy(() => import("./pages/account"));
const Marathon = lazy(() => import("./pages/marathon"));
const Search = lazy(() => import("./search"));
const stats = () => import("./pages/stats");
const Stats = lazy(() => stats().then((m) => ({ default: m.Stats })));
const Activity = lazy(() => stats().then((m) => ({ default: m.Activity })));
const Leaderboard = lazy(() => stats().then((m) => ({ default: m.Leaderboard })));
const Models = lazy(() => stats().then((m) => ({ default: m.Models })));
const Profile = lazy(() => stats().then((m) => ({ default: m.Profile })));
const Maintain = lazy(() => import("./pages/maintain"));
const Admin = lazy(() => import("./pages/admin"));
const Docs = lazy(() => import("./pages/docs"));
const Legal = lazy(() => import("./pages/docs").then((m) => ({ default: m.Legal })));

/** Client navigation starts at the top with focus on the content; cards morph where supported. */
const aroundNav: AroundNavHandler = (navigate, to, options) => {
  const go = () => {
    flushSync(() => navigate(to, options));
    scrollTo(0, 0);
    document.getElementById("main")?.focus({ preventScroll: true });
  };
  if (document.startViewTransition && !reducedMotion()) document.startViewTransition(go);
  else go();
};

const STATS = ["/stats", "/leaderboard", "/models", "/activity", "/u/"];

/** Three rows of bytes: matched, one credited here, and the ones left. */
function Mark() {
  return (
    <svg className="mark" viewBox="0 0 22 22" aria-hidden="true">
      {[[0, 0], [0, 8], [8, 8], [0, 16], [8, 16]].map(([x, y]) => <rect key={`${x}${y}`} x={x} y={y} width="6" height="6" rx="1.5" />)}
      <rect className="m-ltd" x="16" y="16" width="6" height="6" rx="1.5" />
      {[[11, 3], [19, 3], [19, 11]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.3" />)}
    </svg>
  );
}

function Header() {
  const me = useSession().me.data;
  const [at] = useLocation();
  const item = (href: string, name: string, on = at.startsWith(href)) => (
    <Link href={href} aria-current={on ? "page" : undefined}>{name}</Link>
  );
  return (
    <header className="top">
      <Link href="/" className="wordmark" aria-label="Left to Decompile, home"><Mark /><span>Left to Decompile</span></Link>
      <nav aria-label="Main">
        {item("/projects", "Projects")}
        {item("/marathon", "Marathon")}
        {item("/stats", "Stats", STATS.some((p) => at.startsWith(p)))}
        {item("/maintain", "Maintain")}
        <span className="roomy">{item("/docs", "Docs")}{me?.admin && item("/admin", "Admin")}</span>
        <SearchButton />
      </nav>
      <Live />
      <div className="you">
        <Feel />
        <Theme />
        <Link href="/contribute" className="button" aria-current={at === "/contribute" ? "page" : undefined}>Contribute</Link>
        {me && (
          <Link href="/account" className="avatar" aria-label={`Your account, ${me.login}`} aria-current={at === "/account" ? "page" : undefined}>
            {me.avatar_url ? <img src={me.avatar_url} alt="" width="36" height="36" /> : me.login[0]!.toUpperCase()}
          </Link>
        )}
      </div>
    </header>
  );
}

/** Opens with a press, "/" or Ctrl+K. */
function SearchButton() {
  const [open, set] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof Element && e.target.closest("input, select, textarea, dialog");
      if ((e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) || (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); set(true); }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
  return (
    <>
      <button type="button" className="theme find" aria-label="Search" aria-keyshortcuts="/ Control+K" title="Search ( / )" onClick={() => set(true)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.8" cy="8.8" r="5.3" /><path d="m12.8 12.8 4 4" /></svg>
      </button>
      {open && <Suspense><Search close={() => set(false)} /></Suspense>}
    </>
  );
}

const stored = () => {
  try {
    const t = localStorage.getItem("ltd-theme");
    return t === "light" || t === "dark" ? t : undefined;
  } catch { return undefined; }
};
// Dark is the house style; a visitor who asks the system for light, or picks it here, gets light.
const initialTheme = () => stored() ?? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
document.documentElement.dataset.theme = initialTheme();

function Theme() {
  const [theme, set] = useState(initialTheme);
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button type="button" className="theme" aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`} onClick={() => {
      set(next);
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("ltd-theme", next); } catch { /* private mode: the choice lasts for this visit */ }
    }}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        {theme === "dark" ? <path d="M16.5 12.1A7 7 0 0 1 7.9 3.5a7 7 0 1 0 8.6 8.6Z" />
          : <><circle cx="10" cy="10" r="3.4" /><path d="M10 1.8v1.8M10 16.4v1.8M1.8 10h1.8M16.4 10h1.8M4.2 4.2l1.3 1.3M14.5 14.5l1.3 1.3M15.8 4.2l-1.3 1.3M5.5 14.5l-1.3 1.3" /></>}
      </svg>
    </button>
  );
}

function Feel() {
  const [on, set] = useState(feel.on);
  const name = on ? "Turn sound and vibration off" : "Turn sound and vibration on";
  return (
    <button type="button" className="theme" aria-label={name} title={name} onClick={() => set(feel.toggle())}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M3 7.8v4.4h2.8L10 15.6V4.4L5.8 7.8Z" />
        {on ? <path d="M12.8 7.4a3.7 3.7 0 0 1 0 5.2M15 5.2a6.8 6.8 0 0 1 0 9.6" /> : <path d="m13.2 8 4 4M17.2 8l-4 4" />}
      </svg>
    </button>
  );
}

/** Every email link on the site, the ones in rendered documents included, opens a choice that works without a mail app. */
function EmailLinks() {
  const [open, set] = useState<{ Box: typeof import("./contact").default; href: string }>();
  useEffect(() => {
    const press = (e: MouseEvent) => {
      const link = e.target instanceof Element && e.target.closest<HTMLAnchorElement>('a[href^="mailto:"]:not([data-direct])');
      if (!link) return;
      e.preventDefault();
      const { href } = link;
      import("./contact").then((m) => set({ Box: m.default, href }), () => location.assign(href));
    };
    document.addEventListener("click", press);
    return () => document.removeEventListener("click", press);
  }, []);
  return open && <open.Box href={open.href} close={() => set(undefined)} />;
}

function NotFound() {
  useTitle("Not found");
  return <section className="page"><h1>Nothing at this address</h1><p><Link href="/projects">See the projects</Link></p></section>;
}

function App() {
  const { me } = useSession();
  const [, navigate] = useLocation();

  // Sign-in always lands on /contribute; go back to where the visitor started.
  useEffect(() => {
    if (!me.data && !me.error) return;
    const back = sessionStorage.getItem("ltd-return");
    sessionStorage.removeItem("ltd-return");
    if (me.data && back && location.pathname === "/contribute") navigate(back, { replace: true });
  }, [me.data, me.error, navigate]);

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <Header />
      <main id="main" tabIndex={-1}>
        <Suspense fallback={<Load state={{}}>{() => null}</Load>}>
          <Switch>
            <Route path="/" component={Home} />
            <Route path="/projects" component={Projects} />
            <Route path="/projects/:slug">{(p) => <ProjectPage key={p.slug} slug={p.slug} />}</Route>
            <Route path="/contribute"><Contribute /></Route>
            <Route path="/account"><Account /></Route>
            <Route path="/marathon"><Marathon /></Route>
            <Route path="/stats" component={Stats} />
            <Route path="/activity" component={Activity} />
            <Route path="/leaderboard" component={Leaderboard} />
            <Route path="/models" component={Models} />
            <Route path="/u/:login">{(p) => <Profile login={p.login} />}</Route>
            <Route path="/maintain"><Maintain me={me} /></Route>
            <Route path="/admin"><Admin me={me} /></Route>
            <Route path="/docs"><Docs /></Route>
            <Route path="/legal"><Legal /></Route>
            <Route path="/legal/:page">{(p) => <Legal page={p.page} />}</Route>
            <Route><NotFound /></Route>
          </Switch>
        </Suspense>
      </main>
      <footer>
        <p>Free, and in alpha. Left to Decompile hosts no game code, binaries or assets.</p>
        <div className="contact"><Mail /><CopyMail /><OnX /><OurCode>This site on GitHub</OurCode><a href={removal()}>Ask us to remove a game</a></div>
        <nav aria-label="Footer"><Link href="/legal">Legal and privacy</Link><Link href="/docs">Docs</Link>{me.data?.admin && <Link href="/admin">Admin</Link>}</nav>
      </footer>
      <EmailLinks />
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode><Router aroundNav={aroundNav}><SessionProvider><App /></SessionProvider></Router></StrictMode>,
);
