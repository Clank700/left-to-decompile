// Fails the build, and so the deploy, when the download a visitor pays for grows past budget.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const files = readdirSync("dist/assets");
const size = (pattern, gzip = true) =>
  files.filter((f) => pattern.test(f)).reduce((sum, f) => {
    const data = readFileSync(`dist/assets/${f}`);
    return sum + (gzip ? gzipSync(data).length : data.length);
  }, 0);

// [what, bytes now, limit in KB]. Raise a limit only on purpose, and say why in the commit.
const budgets = [
  ["first-load JavaScript (gzip)", size(/^index-.*\.js$/), 95],
  // 9 -> 10: marathon, leaderboards, follows, search, the live corner and project pictures share this one file.
  ["first-load CSS (gzip)", size(/^index-.*\.css$/), 10],
  // Fetched only by someone looking at a run or at what a person contributed.
  ["run and impact CSS (gzip)", size(/^(run-panel|impact)-.*\.css$/), 3],
  ["fonts", size(/\.woff2$/, false), 55],
];

let failed = false;
for (const [name, bytes, limit] of budgets) {
  const over = !bytes || bytes > limit * 1024;
  failed ||= over;
  console.log(`${over ? "OVER " : "ok   "}${name}: ${(bytes / 1024).toFixed(1)} KB of ${limit} KB`);
}
if (failed) process.exit(1);
