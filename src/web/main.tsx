import { lazy, StrictMode, Suspense, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Link, Route, Router, Switch, useLocation, type AroundNavHandler } from "wouter";
import { useApi, type Me } from "./api";
import { Account } from "./pages/account";
import { Contribute } from "./pages/contribute";
import { Home } from "./pages/home";
import { ProjectPage, Projects } from "./pages/projects";
import { Activity, Leaderboard, Models, Profile, Stats } from "./pages/stats";
import { Load, reducedMotion, useTitle } from "./ui";
import "./style.css";

// Occasional pages stay out of the first download.
const Maintain = lazy(() => import("./pages/maintain"));
const Admin = lazy(() => import("./pages/admin"));
const Docs = lazy(() => import("./pages/docs"));
const Legal = lazy(() => import("./pages/docs").then((m) => ({ default: m.Legal })));

/** Client navigation starts at the top with focus on the content; boards morph where supported. */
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

function Mark() {
  return (
    <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
      <path className="m-board" d="M4 2h24a3 3 0 0 1 3 3v15h-3v11H4V20H1V5a3 3 0 0 1 3-3Z" />
      <path className="m-gold" d="M6 17h5v14H6zM13 17h5v14h-5z" />
      <path className="m-bare" d="M21 17h1.6v14H21zM25 17h1.6v14H25z" />
    </svg>
  );
}

function Header({ me }: { me?: Me }) {
  const [at] = useLocation();
  const item = (href: string, name: string, on = at.startsWith(href)) => (
    <Link href={href} aria-current={on ? "page" : undefined}>{name}</Link>
  );
  return (
    <header className="top">
      <Link href="/" className="wordmark" aria-label="Left to Decompile, home"><Mark /><span><i>Left</i> to<br />Decompile</span></Link>
      <nav aria-label="Main">
        {item("/projects", "Projects")}
        {item("/stats", "Stats", STATS.some((p) => at.startsWith(p)))}
        {item("/maintain", "Maintain")}
        {item("/docs", "Docs")}
        {me?.admin && item("/admin", "Admin")}
      </nav>
      <div className="you">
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

const stored = () => { try { return localStorage.getItem("ltd-theme") ?? "system"; } catch { return "system"; } };
const applyTheme = (t: string) => {
  if (t === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
};
applyTheme(stored());

function Theme() {
  const [theme, set] = useState(stored);
  return (
    <fieldset className="theme">
      <legend className="sr">Colour theme</legend>
      {["system", "light", "dark"].map((t) => (
        <label key={t}>
          <input type="radio" name="theme" value={t} checked={theme === t} onChange={() => {
            set(t);
            applyTheme(t);
            try { localStorage.setItem("ltd-theme", t); } catch { /* private mode: the choice lasts for this visit */ }
          }} />
          <span>{t === "system" ? "Auto" : t === "light" ? "Light" : "Dark"}</span>
        </label>
      ))}
    </fieldset>
  );
}

function NotFound() {
  useTitle("Not found");
  return <section className="page"><h1>Nothing at this address</h1><p><Link href="/projects">See the projects</Link></p></section>;
}

function App() {
  const me = useApi<Me>("/api/me");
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
      <Header me={me.data} />
      <main id="main" tabIndex={-1}>
        <Suspense fallback={<Load state={{}}>{() => null}</Load>}>
          <Switch>
            <Route path="/" component={Home} />
            <Route path="/projects" component={Projects} />
            <Route path="/projects/:slug">{(p) => <ProjectPage key={p.slug} slug={p.slug} />}</Route>
            <Route path="/contribute"><Contribute me={me} /></Route>
            <Route path="/account"><Account me={me} /></Route>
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
        <nav aria-label="Footer"><Link href="/legal">Legal and privacy</Link><Link href="/docs">Docs</Link></nav>
        <Theme />
      </footer>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode><Router aroundNav={aroundNav}><App /></Router></StrictMode>,
);
