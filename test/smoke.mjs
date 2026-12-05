// Smoke test for docs/: loads every page in jsdom, fails on script errors,
// exercises every tab, step-through and component button, and checks links.
// It also reads each page without scripts, and checks docs/llms.txt.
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

async function load(page, hash = "", beforeParse) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", e => errors.push(e.message));
  vc.on("error", e => errors.push(String(e)));
  const url = pathToFileURL(join(DOCS, page)).href + hash;
  const dom = await JSDOM.fromFile(join(DOCS, page), { url, runScripts: "dangerously", resources: "usable", virtualConsole: vc, pretendToBeVisual: true, beforeParse });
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
// A citation to lines must open GitHub with those lines highlighted. Its label
// ends in :<a> or :<a>-<b>, and the href must end in the matching #L<a> or
// #L<a>-L<b>. GitHub renders Markdown files and ignores line anchors there,
// so a line link to one needs ?plain=1 to show the source.
const RENDERED = /\.(md|markdown|mdx|rst|adoc)$/i;
function checkLineAnchor(page, href, label) {
  const url = new URL(href);
  const lines = label.match(/:(\d+)(?:-(\d+))?$/);
  const anchor = url.hash.match(/^#L(\d+)(?:-L(\d+))?$/);
  if (lines) {
    check(anchor && anchor[1] === lines[1] && anchor[2] === lines[2],
      `${page}: citation "${label}" must link to #L${lines[1]}${lines[2] ? `-L${lines[2]}` : ""}: ${href}`);
  }
  if (url.hash) {
    check(anchor, `${page}: citation anchor must be #L<a> or #L<a>-L<b>: ${href}`);
    if (anchor && anchor[2]) check(+anchor[2] > +anchor[1], `${page}: citation range must end after it starts: ${href}`);
    if (RENDERED.test(url.pathname)) {
      check(url.searchParams.get("plain") === "1", `${page}: line link to a rendered file needs ?plain=1: ${href}`);
    }
  }
}

function checkLinks(page, doc) {
  for (const a of doc.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href");
    if (/^https?:/.test(href)) {
      check(ALLOWED_EXTERNAL.some(p => href.startsWith(p)), `${page}: external link not allowed: ${href}`);
      if (a.classList.contains("cite")) {
        check(href.includes(SHA), `${page}: citation not pinned: ${href}`);
        checkLineAnchor(page, href, a.textContent);
      }
      continue;
    }
    const [file, frag] = href.split("#");
    const target = file || page;
    check(existsSync(join(DOCS, target)), `${page}: broken link ${href}`);
    if (frag) internalFrags.push({ page, target, frag });
  }
}

const tabIds = {};

// Agents often read a page as text, without running its scripts. All content
// must be in the HTML; scripts only read it to draw the interactive views.
const SEQUENCES = {
  "control-plane.html": { Resume: 14, Suspend: 13 },
  "pod-certificates.html": { "Pod certificate": 8, "Trust bundle": 5 },
  "actor-identity.html": { "Actor certificate": 8, "Actor JWT": 7 },
  "request-path.html": { "": 11 },
  "egress.html": { "": 15 },
  "worker-components.html": { Startup: 8, Run: 14, Checkpoint: 14, Restore: 8, Terminate: 4, Crash: 3 },
  "runtime-processes.html": { Run: 7, Checkpoint: 5, Restore: 5, Terminate: 2, Crash: 3 },
};
const PHRASES = {
  "control-plane.html": ["lease:actor:<atespace>:<name>", "BindActorToWorker", "IMMEDIATE for a sync suspend", "A crashed actor can't resume."],
  "pod-certificates.html": ["podidentity.podcert.ate.dev/identity", "beginRefreshAt", "podcert.ate.dev/canarying: live", "Which pods use each signer", "The localca package comment describes a rotation"],
  "actor-identity.html": ["spiffe://substrate-actor.local/worker-for-actor/", "can_mint_actor_jwt", "egress-mitm.ate.dev:mitm:primary-bundle", "remove-jwt-key removes it"],
  "request-path.html": ["Envoy's ext_proc filter hands the request headers", "X-Ate-Assignment-Stale"],
  "egress.html": ["SO_ORIGINAL_DST", "the relay answers NXDOMAIN"],
  "worker-components.html": ["MintActorCertificate, AcquireWorkerEpoch", "Delegate the pod's cgroup", "Snapshot fidelity", "memborrow (snapshot page-cache budget)"],
  "runtime-processes.html": ["2. Launch in two phases", "watchVM", "PUT /api/v1/vm.restore + tap fds", "The VM comes back paused."],
};
const COMPONENTS = {
  "control-plane.html": { count: 18, kinds: ["api", "na"] },
  "worker-components.html": { count: 27, kinds: ["shared", "binary", "runtime", "na"] },
};
function checkNoScript(page, html) {
  const doc = new JSDOM(html).window.document;
  for (const s of doc.querySelectorAll("script")) {
    check(!s.textContent.includes("href="), `${page}: inline script holds linked content`);
    s.remove();
  }
  const text = doc.body.textContent.replace(/\s+/g, " ");
  for (const p of PHRASES[page] || []) check(text.includes(p), `${page}: no-JS text lacks "${p}"`);
  check(!text.includes("Scroll the diagram"), `${page}: narrow-screen hint is page text`);

  // Static diagrams carry a visible caption that also labels the SVG.
  for (const svg of doc.querySelectorAll("svg.fig")) {
    const cap = svg.closest("figure")?.querySelector("figcaption");
    check(cap && cap.textContent.trim().length > 20, `${page}: diagram without a caption`);
    check(cap && svg.getAttribute("aria-labelledby") === cap.id, `${page}: diagram not labelled by its caption`);
  }

  // Each sequence is a list of steps, under a heading when a page has several.
  const want = SEQUENCES[page];
  if (want) {
    const lists = Object.keys(want).length > 1
      ? [...doc.querySelectorAll("#seqLists > section, #walkLists > section")].map(s => [s.querySelector("h2, h3").textContent, s.querySelectorAll("li")])
      : [["", doc.querySelectorAll("#steps > li")]];
    check(JSON.stringify(lists.map(([name]) => name)) === JSON.stringify(Object.keys(want)), `${page}: sequences ${lists.map(([n]) => n)}`);
    for (const [name, items] of lists) {
      check(items.length === want[name], `${page}: ${name || "sequence"} has ${items.length} steps, want ${want[name]}`);
      for (const li of items) {
        check(li.textContent.trim().length > 10, `${page}: ${name} has an empty step`);
        if (page !== "worker-components.html") {
          check(li.dataset.from && li.dataset.to, `${page}: ${name} step without data-from and data-to`);
          check(li.dataset.label || li.querySelector(".label"), `${page}: ${name} step without a label`);
        }
      }
    }
  }

  const map = COMPONENTS[page];
  if (map) {
    const comps = doc.querySelectorAll("#mapRoot .cdef");
    check(comps.length === map.count, `${page}: ${comps.length} components`);
    for (const c of comps) {
      check(c.querySelector("h3")?.textContent && c.querySelector("p")?.textContent, `${page}: component ${c.dataset.id} lacks a name or description`);
      check(c.querySelectorAll("ul a.cite").length > 0, `${page}: component ${c.dataset.id} has no code link`);
      check(map.kinds.includes(c.dataset.kind), `${page}: component ${c.dataset.id} kind ${c.dataset.kind}`);
      check(c.closest(".box[data-group]"), `${page}: component ${c.dataset.id} has no group`);
    }
  }
  if (page === "worker-components.html") {
    const ids = new Set([...doc.querySelectorAll("#mapRoot .cdef")].map(c => c.dataset.id));
    for (const li of doc.querySelectorAll("#seqLists li")) {
      for (const id of li.dataset.ids.split(" ").filter(Boolean)) check(ids.has(id), `${page}: step names unknown component ${id}`);
    }
    const terms = doc.querySelectorAll("#glossList > dt");
    check(terms.length === 15 && doc.querySelectorAll("#glossList > dd").length === 15, `${page}: glossary has ${terms.length} terms`);
  }
  if (page === "runtime-processes.html") {
    const ideas = [...doc.querySelectorAll("#ideaList > .concept > h3")].map(h => h.textContent);
    check(ideas.length === 8 && ideas.every((t, k) => t.startsWith(`${k + 1}. `)), `${page}: ideas ${ideas}`);
  }
}

// llms.txt lists every page with an absolute link.
{
  const BASE = "https://ridhoq.github.io/agent-substrate-interactive-guide/";
  const path = join(DOCS, "llms.txt");
  check(existsSync(path), "docs/llms.txt is missing");
  if (existsSync(path)) {
    const txt = readFileSync(path, "utf8");
    check(/^# \S/.test(txt), "llms.txt: no H1");
    check(txt.includes(SHA), "llms.txt: no pinned commit");
    check(!txt.includes("\u2014"), "llms.txt: em-dash");
    const linked = new Set();
    for (const [, url] of txt.matchAll(/\]\(([^)]+)\)/g)) {
      if (!url.startsWith(BASE)) continue;
      const file = url.slice(BASE.length) || "index.html";
      check(existsSync(join(DOCS, file)), `llms.txt: broken link ${url}`);
      linked.add(file);
    }
    for (const page of readdirSync(DOCS).filter(f => f.endsWith(".html"))) check(linked.has(page), `llms.txt: no link to ${page}`);
  }
}

// Pages carry no numbers. The index sorts them into topic groups, each an h3
// with an id and a list of cards, and each page's breadcrumb names its group.
// A "Read first" line links the pages a page builds on.
{
  const NUMBERED = /\b[Pp]age \d|\/ \d|^\d+\. /;
  const pages = readdirSync(DOCS).filter(f => f.endsWith(".html"));
  const read = page => new JSDOM(readFileSync(join(DOCS, page), "utf8")).window.document;
  const index = read("index.html");
  const groupOf = {};
  for (const h of index.querySelectorAll("main h3[id]")) {
    let cards = h.nextElementSibling;
    while (cards && !cards.matches(".cards, h2, h3")) cards = cards.nextElementSibling;
    check(cards?.matches(".cards"), `index.html: group ${h.id} has no cards`);
    for (const a of cards?.matches(".cards") ? cards.querySelectorAll("a.card") : []) {
      const href = a.getAttribute("href");
      check(!groupOf[href], `index.html: ${href} is in more than one group`);
      groupOf[href] = { id: h.id, name: h.textContent.trim() };
    }
  }
  for (const h4 of index.querySelectorAll(".card h4")) check(!NUMBERED.test(h4.textContent.trim()), `index.html: numbered card "${h4.textContent}"`);
  for (const page of pages) {
    const doc = read(page);
    for (const el of doc.querySelectorAll("title, h1, header .crumbs")) {
      check(!NUMBERED.test(el.textContent.trim()), `${page}: page number in <${el.tagName.toLowerCase()}> "${el.textContent.trim()}"`);
    }
    for (const a of doc.querySelectorAll("header .readfirst a")) {
      const href = a.getAttribute("href");
      check(pages.includes(href) && href !== "index.html" && href !== page, `${page}: Read first link ${href} is not a page`);
    }
    if (page === "index.html") continue;
    const group = groupOf[page];
    check(group, `${page}: not in a group on index.html`);
    const crumb = doc.querySelector("header .crumbs a:last-child");
    check(group && crumb && crumb.textContent.trim() === group.name && crumb.getAttribute("href") === `index.html#${group.id}`,
      `${page}: breadcrumb ${crumb?.textContent} does not name group ${group?.name}`);
  }
}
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
  // style.css, site.js and search.js carry a content hash, so a browser holding
  // an old copy (Pages sends max-age=600) fetches the new one with the new HTML.
  check(html.includes('<script src="search.js?v='), `${page}: does not load search.js`);
  for (const asset of ["style.css", "site.js", "search.js"]) {
    const want = createHash("sha256").update(readFileSync(join(DOCS, asset))).digest("hex").slice(0, 8);
    for (const m of html.matchAll(new RegExp(`(?:href|src)="${asset.replace(".", "\\.")}(\\?v=[0-9a-f]+)?"`, "g"))) {
      check(m[1] === `?v=${want}`, `${page}: ${asset} must be linked as ${asset}?v=${want}; run npm run bump`);
    }
  }
  for (const rel of ["icon", "apple-touch-icon"]) {
    const m = html.match(new RegExp(`<link rel="${rel}" href="([^"]+)"`));
    check(m && existsSync(join(DOCS, m[1])), `${page}: missing or broken ${rel}`);
  }
  check(html.includes("unofficial guide"), `${page}: no unofficial footer`);
  check(html.includes(`commit/${SHA}`), `${page}: no verified-against note`);
  checkNoScript(page, html);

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
  // A page can have one on each of two tabs, so look only inside the tab that
  // holds the Prev and Next buttons.
  for (const [p, n] of [["prev", "next"], ["wprev", "wnext"]]) {
    const prev = doc.getElementById(p), next = doc.getElementById(n);
    if (!prev) continue;
    const root = prev.closest("main > section");
    const info = root.querySelector("#info, #stepinfo, #winfo");
    const seqButtons = () => [...root.querySelectorAll("#seqbar button, #walkBar button")];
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
        if (root.querySelector(".steps")) check(root.querySelectorAll(".steps li.cur").length === 1, `${label}: not exactly one current step`);
        if (root.querySelector("svg.seq")) check(root.querySelectorAll("svg.seq .msg.cur").length === 1, `${label}: not exactly one current arrow`);
      }
      check(next.disabled, `${label}: next enabled at end`);
      for (let k = 1; k < total; k++) click(prev);
      check(info.textContent.includes(`step 1 of ${total}`), `${label}: did not return to step 1`);
      // Steps are the items of the visible list, or only the diagram's arrows
      // when a page has no list. Lists of other sequences are hidden.
      const items = () => root.querySelector(".steps")
        ? [...root.querySelectorAll(".steps li")].filter(li => !li.closest("[hidden]"))
        : root.querySelectorAll("svg.seq .msg");
      let lit = 0;
      for (let k = 0; k < total; k++) {
        click(items()[k]);
        check(info.textContent.includes(`step ${k + 1} of ${total}`), `${label}: click on step ${k + 1}`);
        lit += root.querySelectorAll("#minimap .comp.lit").length;
        checkLinks(page, doc);
      }
      if (root.querySelector("#minimap")) check(lit > 0, `${label}: no step lights a component`);
      // Clicking an arrow in a sequence diagram selects its step.
      const arrows = () => root.querySelectorAll("svg.seq .msg");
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

// Search: search.js finds the pages through llms.txt, served here from a
// subpath as on a pull request preview, and indexes them. Known queries rank
// the expected page and tab first, and every result links to a page and tab.
// A text fragment must lie inside one block of that page's text, since a
// browser can't match one across blocks.
const BLOCK = "address, article, aside, blockquote, dd, details, div, dl, dt, figcaption, figure, footer, h1, h2, h3, h4, h5, h6, header, li, main, nav, ol, p, pre, section, summary, table, tr, td, th, ul, svg, .cite, .extra, .why, .where";
function blockTexts(doc) {
  const out = [];
  let cur = "";
  const walk = node => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) cur += n.data;
      else if (n.nodeType !== 1 || n.matches("script, style, template")) continue;
      else if (!n.matches(BLOCK)) walk(n);
      else {
        out.push(cur);
        cur = "";
        walk(n);
        out.push(cur);
        cur = "";
      }
    }
  };
  walk(doc.body);
  out.push(cur);
  return out.map(t => t.replace(/\s+/g, " ").trim().toLowerCase()).filter(Boolean);
}
{
  const dom = new JSDOM("<!DOCTYPE html><header></header>", { url: "https://example.test/pr-preview/pr-1/egress.html", runScripts: "outside-only" });
  const fetched = [];
  dom.window.fetch = async url => {
    const u = new URL(url);
    fetched.push(u.pathname);
    const path = join(DOCS, u.pathname.replace("/pr-preview/pr-1/", ""));
    return { ok: existsSync(path), status: 404, text: async () => readFileSync(path, "utf8") };
  };
  dom.window.eval(readFileSync(join(DOCS, "search.js"), "utf8"));
  const { load, search } = dom.window.SiteSearch;
  const entries = await load();
  const pages = readdirSync(DOCS).filter(f => f.endsWith(".html"));
  check(pages.every(p => fetched.includes("/pr-preview/pr-1/" + p)), `search: fetched ${fetched}`);
  check(dom.window.document.querySelector("header form[role=search] input[type=search]"), "search: no search box");
  const top = q => search(entries, q)[0]?.h.split(":~:")[0];
  for (const [q, want] of [
    ["BindActorToWorker", ["control-plane.html#flow"]],
    ["PodCertificateRequest", ["pod-certificates.html#requests", "pod-certificates.html"]],
    ["NXDOMAIN", ["egress.html#path"]],
    ["virtiofsd", ["worker-components.html#map", "runtime-processes.html"]],
    ["egress pol", ["egress.html#policy"]],
    ["About the code links", ["index.html#"]],
  ]) check(want.includes(top(q)), `search: "${q}" ranks ${top(q)} first`);
  check(search(entries, "qzxvbnm").length === 0, "search: nonsense query has results");
  check(search(entries, "virtiofsd zzzz").length === 0, "search: words are not all required");
  const blocks = Object.fromEntries(pages.map(p => [p, blockTexts(new JSDOM(readFileSync(join(DOCS, p), "utf8")).window.document)]));
  for (const e of entries) {
    const [, file, tab, frag] = e.h.match(/^([^#]+)(?:#([^:]*))?(?::~:text=(.*))?$/) || [];
    check(pages.includes(file), `search: ${e.h} names no page`);
    if (tab) check(tabIds[file]?.has(tab) || readFileSync(join(DOCS, file), "utf8").includes(`id="${tab}"`), `search: ${e.h} names no tab`);
    // Steps, terms and rows, and headings and components with a name of two
    // or more words, link to their text.
    const named = ["step", "term", "row"].includes(e.k) || (["head", "comp"].includes(e.k) && e.n.split(" ").length > 1);
    if (named) check(frag, `search: ${e.h} has no text fragment`);
    if (!frag) continue;
    // In a text directive, "-", "," and "&" are syntax.
    check(!/[-,&]/.test(frag), `search: ${e.h} text fragment has an unescaped - , or &`);
    const want = decodeURIComponent(frag).toLowerCase();
    check(blocks[file]?.some(t => t.includes(want)), `search: ${e.h} text fragment is not inside one block of the page`);
  }
  dom.window.close();
}

// The search box. Fetches are served from docs/, and scrollIntoView, which
// jsdom lacks, is a stub.
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(ok, ms = 5000) {
  for (const end = Date.now() + ms; !ok() && Date.now() < end;) await wait(10);
  return ok();
}
function serveDocs(window, online = () => true) {
  window.fetch = async url => {
    if (!online()) throw new TypeError("Failed to fetch");
    const path = join(DOCS, new URL(url).pathname.split("/").pop());
    return { ok: existsSync(path), status: 404, text: async () => readFileSync(path, "utf8") };
  };
  window.Element.prototype.scrollIntoView = () => {};
}
function searchBox(window) {
  const doc = window.document, input = doc.getElementById("search-q"), form = input.form;
  const opened = [];
  doc.addEventListener("click", e => {
    const a = e.target.closest?.(".search-hit");
    if (a) { opened.push(a.getAttribute("href")); e.preventDefault(); }
  });
  return {
    input, form, opened,
    panel: form.querySelector(".search-panel"),
    msg: form.querySelector(".search-msg"),
    hits: () => [...form.querySelectorAll(".search-hit")],
    active: () => input.getAttribute("aria-activedescendant"),
    type: q => { input.value = q; input.dispatchEvent(new window.Event("input", { bubbles: true })); },
    key: (key, el = input) => el.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })),
  };
}

// Typing lists results, arrow keys move the selection, and keys typed in the
// box don't step the page's sequence. Enter opens a result only when the open
// panel lists results for the text in the box. Escape clears, then leaves the
// box and returns to where / was pressed.
{
  const scrolls = [];
  const { dom, doc, errors } = await load("worker-components.html", "#seq", w => {
    serveDocs(w);
    w.scrollTo = (x, y) => scrolls.push(y);
  });
  const s = searchBox(dom.window), info = doc.getElementById("stepinfo");
  s.input.focus();
  s.type("NXDOMAIN");
  check(await until(() => s.hits().length), "search ui: typing lists no results");
  check(s.hits()[0]?.getAttribute("href").startsWith("egress.html#path") && !s.panel.hidden && s.active() === "search-hit-0",
    `search ui: "NXDOMAIN" shows ${s.hits()[0]?.getAttribute("href")}, selected ${s.active()}`);
  s.type("lease");
  check(await until(() => s.hits().length > 2), "search ui: \"lease\" lists fewer than 3 results");
  s.key("ArrowDown");
  check(s.active() === "search-hit-1", `search ui: ArrowDown selects ${s.active()}`);
  s.key("ArrowUp");
  s.key("ArrowUp");
  check(s.active() === `search-hit-${s.hits().length - 1}`, `search ui: ArrowUp from the first selects ${s.active()}`);
  const step = info.textContent;
  s.key("ArrowRight");
  check(info.textContent === step, `search ui: ArrowRight in the box moved the sequence to ${info.textContent}`);
  s.key("ArrowRight", doc.body);
  check(info.textContent !== step, "search ui: ArrowRight on the page doesn't step the sequence");

  s.type("BindActorToWorker");
  s.form.requestSubmit();
  check(s.opened.length === 0, `search ui: Enter right after typing opened ${s.opened}`);
  check(await until(() => s.hits()[0]?.getAttribute("href").startsWith("control-plane.html")), "search ui: Enter doesn't search now");
  s.form.requestSubmit();
  check(s.opened.length === 1 && s.opened[0].startsWith("control-plane.html#flow"), `search ui: Enter opened ${s.opened}`);
  // Opening a result closes the panel. Enter shows it again.
  s.form.requestSubmit();
  check(s.opened.length === 1 && !s.panel.hidden, `search ui: Enter with the panel closed opened ${s.opened.slice(1)}`);

  s.type("NXDOMAIN");
  await until(() => s.hits()[0]?.getAttribute("href").startsWith("egress.html"));
  s.type("");
  s.form.requestSubmit();
  check(s.opened.length === 1 && s.panel.hidden, `search ui: Enter in an empty box opened ${s.opened.slice(1)}`);

  s.type("lease");
  doc.getElementById("next").focus();
  await wait(200);
  check(s.panel.hidden, "search ui: the panel opened after focus left the box");

  s.input.focus();
  check(await until(() => s.hits().length && !s.panel.hidden), "search ui: focus doesn't show results");
  s.key("Escape");
  check(s.input.value === "" && s.panel.hidden && doc.activeElement === s.input, "search ui: first Escape doesn't clear the box");
  s.key("Escape");
  check(doc.activeElement !== s.input, "search ui: second Escape doesn't leave the box");

  dom.window.scrollY = 700;
  s.key("/", doc.body);
  check(doc.activeElement === s.input, "search ui: / doesn't focus the box");
  dom.window.scrollY = 0;
  s.key("Escape");
  check(scrolls.at(-1) === 700, `search ui: Escape after / scrolls to ${scrolls.at(-1)}`);
  check(errors.length === 0, `search ui: script errors: ${errors.join("; ")}`);
  dom.window.close();
}

// A failed load shows a short message, and the next query fetches again.
{
  const dom = new JSDOM("<!DOCTYPE html><header></header>", { url: "https://example.test/egress.html", runScripts: "outside-only" });
  let online = false, calls = 0;
  serveDocs(dom.window, () => (calls++, online));
  dom.window.eval(readFileSync(join(DOCS, "search.js"), "utf8"));
  await until(() => dom.window.document.getElementById("search-q"));
  const s = searchBox(dom.window);
  s.input.focus();
  s.type("NXDOMAIN");
  check(await until(() => /couldn't load/i.test(s.msg.textContent)), `search retry: offline message is "${s.msg.textContent}"`);
  online = true;
  const before = calls;
  s.type("NXDOMAIN ");
  check(await until(() => s.hits().length > 0), `search retry: no results after the network came back: "${s.msg.textContent}"`);
  check(calls > before, "search retry: did not fetch again");
  dom.window.close();
}

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("All smoke checks passed.");
