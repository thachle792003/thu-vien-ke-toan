import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const fail = (message) => { console.error("FAIL:", message); process.exitCode = 1; };
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

try {
  const tools = readJson("tools.json");
  const guideDoc = readJson("guides.json");
  const guides = Array.isArray(guideDoc.guides) ? guideDoc.guides : [];
  if (!Array.isArray(tools) || tools.length !== 12) fail(`Expected 12 tools, found ${tools?.length}`);

  const ids = tools.map((x) => x.id);
  if (new Set(ids).size !== ids.length) fail("Duplicate tool IDs detected");

  for (const tool of tools) {
    if (!tool.id || !tool.name || !tool.path) { fail(`Missing required manifest fields: ${JSON.stringify(tool)}`); continue; }
    const file = path.resolve(tool.path.replace(/^\.\//, ""));
    if (!fs.existsSync(file)) fail(`Missing tool file: ${tool.path}`);
  }

  const guideIds = new Set(guides.map((x) => x.id));
  for (const id of ids) if (!guideIds.has(id)) fail(`Missing guide for tool ID: ${id}`);
  for (const id of guideIds) if (!ids.includes(id)) fail(`Guide references unknown tool ID: ${id}`);

  for (const file of ["worker.js", "session-manager.js"]) {
    const source = fs.readFileSync(file, "utf8");
    const parseable = file === "worker.js" ? source.replace(/^\\s*export\\s+default\\s+/, "const worker = ") : source;
    new vm.Script(parseable, { filename: file });
  }

  const html = fs.readFileSync("index.html", "utf8");
  const inlineScripts = [...html.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)];
  if (!inlineScripts.length) fail("No inline application script found in index.html");
  inlineScripts.forEach((match, i) => new vm.Script(match[1], { filename: `index.html:inline-script-${i+1}` }));

  if (!process.exitCode) console.log(`PASS: ${tools.length} tools, ${guides.length} guides, all paths and JavaScript syntax checks valid.`);
} catch (error) {
  fail(error.stack || String(error));
}
