import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const patterns = [
  ["GitHub fine-grained token", /\\bgithub_pat_[A-Za-z0-9_]{50,}\\b/g],
  ["GitHub classic token", /\\bgh[pousr]_[A-Za-z0-9]{36,}\\b/g],
  ["AWS access key ID", /\\bAKIA[0-9A-Z]{16}\\b/g],
  ["Google API key", /\\bAIza[0-9A-Za-z_-]{35}\\b/g],
  ["Slack token", /\\bxox[baprs]-[A-Za-z0-9-]{20,}\\b/g],
  ["Private key block", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g],
  ["OpenAI API key", /\\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}\\b/g]
];

const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\\0").filter(Boolean);
const findings = [];
let scanned = 0;
for (const file of files) {
  const fullPath = path.resolve(file);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) continue;
  const stat = fs.statSync(fullPath);
  if (stat.size > 12 * 1024 * 1024) continue;
  const buffer = fs.readFileSync(fullPath);
  if (buffer.includes(0)) continue;
  const content = buffer.toString("utf8");
  scanned++;
  for (const [label, regex] of patterns) {
    regex.lastIndex = 0;
    if (regex.test(content)) findings.push({ file, label });
  }
}
if (findings.length) {
  for (const item of findings) console.error("FAIL: credential-like material detected (" + item.label + ") in " + item.file + ". Secret values are intentionally not printed.");
  process.exitCode = 1;
} else {
  console.log("PASS: scanned " + scanned + " tracked text files; no high-confidence credential patterns found.");
}
