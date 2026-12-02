// Smoke test for docs/: loads every page in jsdom, fails on script errors,
// exercises every tab, step-through and component button, and checks links.
import { JSDOM, VirtualConsole } from "jsdom";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DOCS = join(dirname(fileURLToPath(import.meta.url)), "..", "docs");
const SHA = "dee4d2c28529709f9de00ec98f00891c6e652df4";
const ALLOWED_EXTERNAL = [
  `https://github.com/agent-substrate/substrate/blob/${SHA}/`,
  `https://github.com/agent-substrate/substrate/tree/${SHA}/`,
  `https://github.com/agent-substrate/substrate/commit/${SHA}`,
  "https://github.com/agent-substrate/substrate",
  "https://ate.dev/docs/",
];

let failures = 0;
function check(ok, msg) {
  if (!ok) { failures++; console.error("FAIL " + msg); }
}

async function load(page, hash = "") {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", e => errors.push(e.message));
  vc.on("error", e => errors.push(String(e)));
  const url = pathToFileURL(join(DOCS, page)).href + hash;
  const dom = await JSDOM.fromFile(join(DOCS, page), { url, runScripts: "dangerously", resources: "usable", virtualConsole: vc, pretendToBeVisual: true });
  await new Promise(r => dom.window.addEventListener("load", r));
  dom.window.addEventListener("error", e => errors.push(e.message));
  return { dom, doc: dom.window.document, errors };
}

function click(el) {
  el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent("click", { bubbles: true }));
}

// External links must be on the allow list and citations pinned. Internal
// links must resolve to a file; fragments are checked at the end.
const internalFrags = [];
function checkLinks(page, doc) {
  for (const a of doc.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href");
    if (/^https?:/.test(href)) {
      check(ALLOWED_EXTERNAL.some(p => href.startsWith(p)), `${page}: external link not allowed: ${href}`);
      if (a.classList.contains("cite")) check(href.includes(SHA), `${page}: citation not pinned: ${href}`);
      continue;
    }
    const [file, frag] = href.split("#");
    const target = file || page;
    check(existsSync(join(DOCS, target)), `${page}: broken link ${href}`);
    if (frag) internalFrags.push({ page, target, frag });
  }
}

const tabIds = {};
for (const page of readdirSync(DOCS).filter(f => f.endsWith(".html"))) {
  try {
    await checkPage(page);
  } catch (e) {
    check(false, `${page}: ${e.stack}`);
  }
}

async function checkPage(page) {
  const html = readFileSync(join(DOCS, page), "utf8");
  for (const m of html.matchAll(/<(?:script|link|img)[^>]+(?:src|href)="([^"]+)"/g)) {
    check(!/^(https?:)?\/\//.test(m[1]), `${page}: external resource ${m[1]}`);
  }
  check(html.includes('name="viewport"'), `${page}: no viewport meta`);
  // style.css and site.js carry a content hash, so a browser holding an old
  // copy (Pages sends max-age=600) fetches the new one with the new HTML.
  for (const asset of ["style.css", "site.js"]) {
    const want = createHash("sha256").update(readFileSync(join(DOCS, asset))).digest("hex").slice(0, 8);
    for (const m of html.matchAll(new RegExp(`(?:href|src)="${asset.replace(".", "\\.")}(\\?v=[0-9a-f]+)?"`, "g"))) {
      check(m[1] === `?v=${want}`, `${page}: ${asset} must be linked as ${asset}?v=${want}`);
    }
  }
  for (const rel of ["icon", "apple-touch-icon"]) {
    const m = html.match(new RegExp(`<link rel="${rel}" href="([^"]+)"`));
    check(m && existsSync(join(DOCS, m[1])), `${page}: missing or broken ${rel}`);
  }
  check(html.includes("unofficial guide"), `${page}: no unofficial footer`);
  check(html.includes(`commit/${SHA}`), `${page}: no verified-against note`);

  const { doc, errors, dom } = await load(page);
  checkLinks(page, doc);
  tabIds[page] = new Set([...doc.querySelectorAll("#tabs button")].map(b => b.dataset.tab));

  // Tabs.
  for (const b of doc.querySelectorAll("#tabs button")) {
    click(b);
    const active = [...doc.querySelectorAll("main > section.active")].map(s => s.id);
    check(active.length === 1 && active[0] === b.dataset.tab, `${page}: tab ${b.dataset.tab} shows ${active}`);
    check(b.classList.contains("active"), `${page}: tab button ${b.dataset.tab} not marked active`);
  }

  // Step-throughs: walk every sequence to its end and back, then click steps.
  for (const [p, n] of [["prev", "next"], ["wprev", "wnext"]]) {
    const prev = doc.getElementById(p), next = doc.getElementById(n);
    if (!prev) continue;
    const info = doc.getElementById("info") || doc.getElementById("stepinfo") || doc.getElementById("winfo");
    const seqButtons = () => [...doc.querySelectorAll("#seqbar button, #walkBar button")];
    const names = seqButtons().length ? seqButtons().map(b => b.textContent) : [""];
    for (const name of names) {
      const label = name || page;
      if (name) {
        click(seqButtons().find(b => b.textContent === name));
        check(seqButtons().find(b => b.textContent === name).classList.contains("active"), `${label}: sequence button not active`);
      }
      check(prev.disabled, `${label}: prev enabled at start`);
      const m = info.textContent.match(/of (\d+)/);
      check(m, `${label}: no step counter`);
      if (!m) continue;
      const total = +m[1];
      for (let k = 1; k < total; k++) {
        click(next);
        check(info.textContent.includes(`step ${k + 1} of ${total}`), `${label}: after next: ${info.textContent}`);
        if (doc.querySelector(".steps")) check(doc.querySelectorAll(".steps li.cur").length === 1, `${label}: not exactly one current step`);
        if (doc.querySelector("svg.seq")) check(doc.querySelectorAll("svg.seq .msg.cur").length === 1, `${label}: not exactly one current arrow`);
      }
      check(next.disabled, `${label}: next enabled at end`);
      for (let k = 1; k < total; k++) click(prev);
      check(info.textContent.includes(`step 1 of ${total}`), `${label}: did not return to step 1`);
      // Steps are list items, or only the diagram's arrows when a page has no list.
      const items = () => doc.querySelector(".steps") ? doc.querySelectorAll(".steps li") : doc.querySelectorAll("svg.seq .msg");
      let lit = 0;
      for (let k = 0; k < total; k++) {
        click(items()[k]);
        check(info.textContent.includes(`step ${k + 1} of ${total}`), `${label}: click on step ${k + 1}`);
        lit += doc.querySelectorAll("#minimap .comp.lit").length;
        checkLinks(page, doc);
      }
      if (doc.getElementById("minimap")) check(lit > 0, `${label}: no step lights a component`);
      // Clicking an arrow in a sequence diagram selects its step.
      const arrows = () => doc.querySelectorAll("svg.seq .msg");
      if (arrows().length) {
        check(arrows().length === total, `${label}: ${arrows().length} arrows for ${total} steps`);
        for (let k = 0; k < total; k++) {
          click(arrows()[k]);
          check(info.textContent.includes(`step ${k + 1} of ${total}`), `${label}: click on arrow ${k + 1}`);
        }
      }
    }
  }

  // Component map: every box opens its detail with at least one code link.
  for (const c of doc.querySelectorAll("#mapRoot .comp")) {
    click(c);
    const h3 = doc.querySelector("#detail h3");
    check(h3 && c.textContent.includes(h3.textContent), `${page}: component ${c.dataset.id} detail`);
    check(doc.querySelectorAll("#detail a.cite").length > 0, `${page}: component ${c.dataset.id} has no code link`);
    checkLinks(page, doc);
  }

  // Rendered text: no em-dashes or unexpanded citation markers.
  const text = doc.body.innerHTML;
  check(!text.includes("\u2014"), `${page}: em-dash in rendered page`);
  check(!text.includes("[["), `${page}: unexpanded citation marker`);
  checkLinks(page, doc);

  check(errors.length === 0, `${page}: script errors: ${errors.join("; ")}`);
  dom.window.close();
}

// Fragments must name a tab or an element on the target page.
for (const { page, target, frag } of internalFrags) {
  const html = readFileSync(join(DOCS, target), "utf8");
  check((tabIds[target] && tabIds[target].has(frag)) || html.includes(`id="${frag}"`), `${page}: link ${target}#${frag} has no target`);
}

// Opening a page with a hash shows that tab.
for (const [page, ids] of Object.entries(tabIds)) {
  for (const id of ids) {
    const { doc, errors, dom } = await load(page, "#" + id);
    const active = [...doc.querySelectorAll("main > section.active")].map(s => s.id);
    check(active.length === 1 && active[0] === id, `${page}#${id}: opened ${active}`);
    check(errors.length === 0, `${page}#${id}: script errors: ${errors.join("; ")}`);
    dom.window.close();
  }
}

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("All smoke checks passed.");
