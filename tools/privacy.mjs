// Refuses to build or push files that would identify whoever is working on them. The
// name to look for is read from this machine at run time, so it is never written here.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { userInfo } from "node:os";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const patterns = [/[A-Za-z]:[\\/]+Users[\\/]/, /\/(?:home|Users)\/(?!runner\b)[a-z][\w.-]+\//];
const user = userInfo().username;
if (!/^(root|runner|admin|user)$/i.test(user)) patterns.push(new RegExp(`\\b${user.replace(/\W/g, "\\$&")}\\b`, "i"));

// The one address the operator chose to publish, and ones that belong to nobody.
const allowed = /^(silt-chaffing-clay@duck\.com|noreply@anthropic\.com|[^@]+@(users\.noreply\.github\.com|([\w-]+\.)*example(\.(com|org|net|invalid))?|[\w.-]+\.invalid))$/i;

const found = [];
for (const file of git("ls-files", "--cached", "--others", "--exclude-standard").split("\n").filter(Boolean)) {
  let text;
  try { text = readFileSync(file, "latin1"); } catch { continue; }
  if (patterns.some((p) => p.test(text))) found.push(file);
  if (file === "package-lock.json" || text.includes("\0")) continue;
  for (const [address] of text.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi))
    if (!allowed.test(address)) found.push(`${file}: an email address other than the public contact`);
}
const email = git("config", "user.email").trim();
if (!/@(users\.noreply\.github\.com|duck\.com)$/.test(email)) found.push("git config user.email is a personal address");

if (found.length) {
  console.error(`Personal details found, not publishing:\n  ${found.join("\n  ")}`);
  process.exit(1);
}
console.log("ok   no personal paths, usernames or addresses");
