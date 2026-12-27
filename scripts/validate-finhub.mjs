import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const fail = (message) => { console.error("FAIL:", message); process.exitCode = 1; };
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

try {
  const tools = readJson("tools.json");
  const guideDoc = readJson("guides.json");
  const guides = Array.isArray(guideDoc.guides) ? guideDoc.guides : [];
  if (!Array.isArray(tools) || tools.length === 0) fail("No tools found in tools.json");

  const ids = tools.map((x) => x.id);
  if (new Set(ids).size !== ids.length) fail("Duplicate tool IDs detected");

  for (const tool of tools) {
    if (!tool.id || !tool.name || !tool.path || !tool.image) {
      fail(`Missing required manifest fields or cover image: ${JSON.stringify(tool)}`);
      continue;
    }
    const file = path.resolve(tool.path.replace(/^\.\//, ""));
    if (!fs.existsSync(file)) fail(`Missing tool file: ${tool.path}`);
    const imagePath = tool.image.split("#")[0].replace(/^\.\//, "");
    const coverFile = path.resolve(imagePath);
    if (!fs.existsSync(coverFile)) fail(`Missing tool cover: ${tool.image}`);
    else {
      const coverId = tool.image.split("#")[1];
      const coverSvg = fs.readFileSync(coverFile, "utf8");
      if (!coverId || !coverSvg.includes(`<symbol id="${coverId}"`)) {
        fail(`Missing SVG symbol for tool cover: ${tool.image}`);
      }
    }
  }

  const guideIds = new Set(guides.map((x) => x.id));
  for (const id of ids) if (!guideIds.has(id)) fail(`Missing guide for tool ID: ${id}`);
  for (const id of guideIds) if (!ids.includes(id)) fail(`Guide references unknown tool ID: ${id}`);
  if (guides.length !== tools.length) fail(`Expected one guide per tool; found ${guides.length} guides for ${tools.length} tools`);

  const sessionManager = fs.readFileSync("session-manager.js", "utf8");
  new vm.Script(sessionManager, { filename: "session-manager.js" });
  const html = fs.readFileSync("index.html", "utf8");
  const inlineScripts = [...html.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)];
  if (!inlineScripts.length) fail("No inline application script found in index.html");
  inlineScripts.forEach((match, i) => new vm.Script(match[1], { filename: `index.html:inline-script-${i+1}` }));

  if (!process.exitCode) console.log(`PASS: ${tools.length} tools, ${guides.length} guides, all paths, covers and JavaScript syntax checks valid.`);
} catch (error) {
  fail(error.stack || String(error));
}
