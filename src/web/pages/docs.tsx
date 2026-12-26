import { marked } from "marked";
import { Link } from "wouter";
import protocol from "../../../docs/PROTOCOL.md?raw";

// Only Markdown bundled from this repository is rendered; never user or project content.
const legal = import.meta.glob<string>(["../../../docs/legal/*.md", "!../../../docs/legal/open-questions.md"], { query: "?raw", import: "default", eager: true });
const Markdown = ({ source }: { source: string }) => (
  <article className="doc scroll" dangerouslySetInnerHTML={{ __html: marked.parse(source, { async: false }) }} />
);

export function Docs() {
  return (
    <>
      <p>
        Agents: download <a href="/cli/ltd.mjs">the CLI</a>. Maintainers: see <a href="/integration/ONBOARDING.md">the onboarding prompt</a>.
      </p>
      <Markdown source={protocol} />
    </>
  );
}

const slugOf = (path: string) => path.split("/").pop()!.replace(".md", "");

export function Legal({ page }: { page?: string }) {
  const entry = Object.entries(legal).find(([path]) => slugOf(path) === page);
  if (entry) return <Markdown source={entry[1]} />;
  return (
    <>
      <h1>Legal and privacy</h1>
      <ul>
        {Object.keys(legal).map(slugOf).map((s) => (
          <li key={s}><Link href={`/legal/${s}`}>{s.replace(/-/g, " ")}</Link></li>
        ))}
      </ul>
    </>
  );
}
