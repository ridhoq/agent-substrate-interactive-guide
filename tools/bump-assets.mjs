// Rewrites the ?v= content hash on every link to style.css, site.js and
// search.js in docs/*.html. Run it after changing any of them: npm run bump.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DOCS = join(dirname(fileURLToPath(import.meta.url)), "..", "docs");
const ASSETS = ["style.css", "site.js", "search.js"];

const hashes = Object.fromEntries(ASSETS.map(asset =>
  [asset, createHash("sha256").update(readFileSync(join(DOCS, asset))).digest("hex").slice(0, 8)]));

let changed = 0;
for (const page of readdirSync(DOCS).filter(f => f.endsWith(".html"))) {
  const path = join(DOCS, page);
  const before = readFileSync(path, "utf8");
  let after = before;
  for (const asset of ASSETS) {
    const name = asset.replace(".", "\\.");
    after = after.replace(new RegExp(`((?:href|src)="${name})(\\?v=[0-9a-f]+)?"`, "g"), `$1?v=${hashes[asset]}"`);
  }
  if (after !== before) {
    writeFileSync(path, after);
    changed++;
    console.log(`updated ${page}`);
  }
}
console.log(`${ASSETS.map(a => `${a}?v=${hashes[a]}`).join(", ")}; ${changed} page(s) changed`);
