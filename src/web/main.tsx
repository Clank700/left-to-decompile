import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Link, Route, Switch } from "wouter";
import { useApi, type Me } from "./api";
import { Admin } from "./pages/admin";
import { Contribute } from "./pages/contribute";
import { Docs, Legal } from "./pages/docs";
import { Maintain } from "./pages/maintain";
import { Activity, Home, Leaderboard, Models, Profile, ProjectPage, Projects } from "./pages/public";
import "./style.css";

function App() {
  const me = useApi<Me>("/api/me");
  return (
    <>
      <header>
        <Link href="/" className="brand">Left to Decompile</Link>
        <nav>
          <Link href="/projects">Projects</Link>
          <Link href="/contribute">Contribute</Link>
          <Link href="/activity">Activity</Link>
          <Link href="/leaderboard">Leaderboard</Link>
          <Link href="/models">Models</Link>
          <Link href="/maintain">Maintain</Link>
          <Link href="/docs">Docs</Link>
          {me.data?.admin && <Link href="/admin">Admin</Link>}
        </nav>
      </header>
      <main>
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/projects" component={Projects} />
          <Route path="/projects/:slug">{(p) => <ProjectPage slug={p.slug} />}</Route>
          <Route path="/contribute"><Contribute me={me} /></Route>
          <Route path="/activity" component={Activity} />
          <Route path="/leaderboard" component={Leaderboard} />
          <Route path="/models" component={Models} />
          <Route path="/u/:login">{(p) => <Profile login={p.login} />}</Route>
          <Route path="/maintain"><Maintain me={me} /></Route>
          <Route path="/admin"><Admin me={me} /></Route>
          <Route path="/docs" component={Docs} />
          <Route path="/legal"><Legal /></Route>
          <Route path="/legal/:page">{(p) => <Legal page={p.page} />}</Route>
          <Route><h1>Not found</h1></Route>
        </Switch>
      </main>
      <footer>
        <Link href="/legal">Legal and privacy</Link>
        <span>Alpha. Hosts no game code, binaries or assets.</span>
      </footer>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
