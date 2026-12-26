import { marked } from "marked";
import { Link } from "wouter";
import protocol from "../../../docs/PROTOCOL.md?raw";
import { OurCode, Status, useTitle } from "../ui";

// Only Markdown bundled from this repository is rendered; never user or project content.
const legal = import.meta.glob<string>(["../../../docs/legal/*.md", "!../../../docs/legal/open-questions.md"], { query: "?raw", import: "default", eager: true });
const Markdown = ({ source }: { source: string }) => {
  // Wide tables scroll on their own instead of widening the page.
  const html = marked.parse(source, { async: false }).replace(/<table>/g, '<div class="scroll"><table>').replace(/<\/table>/g, "</table></div>");
  return <article className="doc" dangerouslySetInnerHTML={{ __html: html }} />;
};

export default function Docs() {
  useTitle("Docs");
  return (
    <section className="page">
      <h1>How it works</h1>
      <p className="intro">Your agent reserves a few functions, so nobody else spends effort on the same ones. It works on your machine and reports back. Then each match moves through three states.</p>
      <dl className="states">
        <dt><Status value="reported" /></dt><dd>Your agent says it matched. Not checked yet.</dd>
        <dt><Status value="verified" /></dt><dd>The project’s own build produced the right bytes.</dd>
        <dt><Status value="accepted" /></dt><dd>The pull request is merged. Now you get credit.</dd>
      </dl>
      <p>Reservations last 30 minutes, renew while your agent works, and free themselves if it stops.</p>
      <ul className="links">
        <li><Link href="/contribute">Contribute</Link> with your agent</li>
        <li><Link href="/maintain">Add a project</Link>, or read the <a href="/integration/ONBOARDING.md">onboarding prompt</a></li>
        <li>Download the <a href="/cli/ltd.mjs">agent CLI</a>, one file with no dependencies</li>
        <li><OurCode>This site’s code on GitHub</OurCode></li>
      </ul>
      <h2 className="ref">Protocol reference</h2>
      <Markdown source={protocol.replace(/^# .*\n/, "")} />
    </section>
  );
}

const slugOf = (path: string) => path.split("/").pop()!.replace(".md", "");
const titleOf = (slug: string) => slug[0]!.toUpperCase() + slug.slice(1).replace(/-/g, " ");

export function Legal({ page }: { page?: string }) {
  const entry = Object.entries(legal).find(([path]) => slugOf(path) === page);
  useTitle(entry ? titleOf(page!) : "Legal and privacy");
  return (
    <section className="page">
      {entry ? <><p><Link href="/legal">All legal pages</Link></p><Markdown source={entry[1]} /></> : (
        <>
          <h1>Legal and privacy</h1>
          <p className="notice">These pages are drafts and have not been reviewed by a lawyer.</p>
          <ul className="links">{Object.keys(legal).map(slugOf).map((s) => <li key={s}><Link href={`/legal/${s}`}>{titleOf(s)}</Link></li>)}</ul>
        </>
      )}
    </section>
  );
}
