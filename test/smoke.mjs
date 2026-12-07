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

// The panel under a sequence diagram shows a copy of the current step, after
// the step's number.
function checkStepNow(label, root, k) {
  const now = root.querySelector(".stepnow");
  if (!now) return;
  const li = [...root.querySelectorAll(".steps li.cur")].find(li => !li.closest("[hidden]"));
  check(li && now.querySelector(".num")?.textContent === `${k + 1}.` && now.textContent === `${k + 1}.` + li.textContent,
    `${label}: current-step panel does not show step ${k + 1}`);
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
  // style.css and site.js carry a content hash, so a browser holding an old
  // copy (Pages sends max-age=600) fetches the new one with the new HTML.
  for (const asset of ["style.css", "site.js"]) {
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
    // A sequence page's script puts the diagram and the list in two columns,
    // below the buttons that pick a sequence.
    if (/setupSequence(List|Set)\(/.test(html)) {
      const cols = root.querySelector(".seqcols");
      check(cols?.querySelector(".seqfig svg.seq") && cols.querySelector(".seqfig .stepnow") && cols.querySelector(".seqside .steps") && cols.contains(prev),
        `${page}: diagram and steps not laid out in columns`);
      check(!cols?.querySelector("#seqbar"), `${page}: sequence buttons inside the columns`);
    }
    const names = seqButtons().length ? seqButtons().map(b => b.textContent) : [""];
    for (const name of names) {
      const label = name || page;
      if (name) {
        click(seqButtons().find(b => b.textContent === name));
        check(seqButtons().find(b => b.textContent === name).classList.contains("active"), `${label}: sequence button not active`);
      }
      check(prev.disabled, `${label}: prev enabled at start`);
      checkStepNow(label, root, 0);
      const m = info.textContent.match(/of (\d+)/);
      check(m, `${label}: no step counter`);
      if (!m) continue;
      const total = +m[1];
      for (let k = 1; k < total; k++) {
        click(next);
        check(info.textContent.includes(`step ${k + 1} of ${total}`), `${label}: after next: ${info.textContent}`);
        if (root.querySelector(".steps")) check(root.querySelectorAll(".steps li.cur").length === 1, `${label}: not exactly one current step`);
        if (root.querySelector("svg.seq")) check(root.querySelectorAll("svg.seq .msg.cur").length === 1, `${label}: not exactly one current arrow`);
        checkStepNow(label, root, k);
      }
      check(next.disabled, `${label}: next enabled at end`);
      for (let k = 1; k < total; k++) click(prev);
      check(info.textContent.includes(`step 1 of ${total}`), `${label}: did not return to step 1`);
      checkStepNow(label, root, 0);
      // Steps are the items of the visible list, or only the diagram's arrows
      // when a page has no list. Lists of other sequences are hidden.
      const items = () => root.querySelector(".steps")
        ? [...root.querySelectorAll(".steps li")].filter(li => !li.closest("[hidden]"))
        : root.querySelectorAll("svg.seq .msg");
      let lit = 0;
      for (let k = 0; k < total; k++) {
        click(items()[k]);
        check(info.textContent.includes(`step ${k + 1} of ${total}`), `${label}: click on step ${k + 1}`);
        checkStepNow(label, root, k);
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
          checkStepNow(label, root, k);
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

// Fitting a diagram to its column needs layout, which jsdom lacks. These
// checks stub it: the diagram column is size.width wide, text is 7px wide per
// character, and size.observers collects ResizeObserver callbacks.
function stubLayout(win, size) {
  win.SVGElement.prototype.getBBox = function () {
    const w = this.textContent.length * 7, x = +this.getAttribute("x");
    return { x: this.matches(".self") ? x : x - w / 2, y: 0, width: w, height: 14 };
  };
  Object.defineProperty(win.SVGSVGElement.prototype, "viewBox", {
    get() {
      const [, , width, height] = this.getAttribute("viewBox").split(" ").map(Number);
      return { baseVal: { width, height } };
    },
  });
  for (const [prop, cls] of [["clientWidth", "seqwrap"], ["offsetWidth", "seqfig"]]) {
    const base = Object.getOwnPropertyDescriptor(win.HTMLElement.prototype, prop) || Object.getOwnPropertyDescriptor(win.Element.prototype, prop);
    Object.defineProperty(win.HTMLElement.prototype, prop, {
      get() { return this.classList.contains(cls) ? size.width : base.get.call(this); },
    });
  }
  win.ResizeObserver = class { constructor(cb) { size.observers.push(cb); } observe() {} };
}

// A diagram closes up its lanes to fit, but not below MIN_GAP (120), and not
// so far that a label runs out of the diagram.
{
  const size = { width: 0, observers: [] };
  const { dom, doc, errors } = await load("request-path.html", "", win => stubLayout(win, size));
  const el = Object.assign(doc.body.appendChild(doc.createElement("div")), { id: "fit" });
  const lanes = ["a", "b", "c", "d", "e"].map(id => ({ id, label: id }));
  const gap = (fit, label = "x") => {
    dom.window.drawSequence(el, { lanes, msgs: [{ from: "a", to: "b", label }], cur: 0, pick() {}, fit });
    const [x0, x1] = [...el.querySelectorAll("line.life")].map(l => +l.getAttribute("x1"));
    return x1 - x0;
  };
  check(gap(700) === 135, `fit: a 700px diagram has lane gap ${gap(700)}, want 135`);
  check(gap(400) === 120, `fit: a 400px diagram has lane gap ${gap(400)}, want MIN_GAP`);
  // The label of 1 -> 2 is centred at 80 + gap / 2, so a 294px label needs a gap of 134.
  check(gap(400, "x".repeat(40)) === 140, `fit: a long label leaves lane gap ${gap(400, "x".repeat(40))}, want 140`);
  check(errors.length === 0, `fit: script errors: ${errors.join("; ")}`);
  dom.window.close();
}

// A resize redraws the diagram. The panel keeps the same step, so a focused
// link in it keeps focus. Its links are copies, and Tab skips them.
{
  const size = { width: 700, observers: [] };
  const { dom, doc, errors } = await load("request-path.html", "", win => stubLayout(win, size));
  const k = [...doc.querySelectorAll("#steps > li")].findIndex(li => li.querySelector("a.cite"));
  click(doc.querySelectorAll("#steps > li")[k]);
  const link = doc.querySelector(".stepnow a.cite");
  check([...doc.querySelectorAll(".stepnow a")].every(a => a.tabIndex === -1), "resize: a link in the current-step panel is in the tab order");
  link.focus();
  const svg = doc.querySelector("#seq svg");
  size.width = 600;
  size.observers.forEach(cb => cb([]));
  check(size.observers.length === 1 && doc.querySelector("#seq svg") !== svg, "resize: the diagram is not drawn again");
  check(doc.activeElement === link && link.isConnected, `resize: focus moved from the panel link to ${doc.activeElement.tagName}`);
  checkStepNow("resize", doc, k);
  check(errors.length === 0, `resize: script errors: ${errors.join("; ")}`);
  dom.window.close();
}

// The diagram sits beside the list only if it keeps SEQ_MIN_SCALE (0.8) of
// its size. request-path has 6 lanes, at least 760px wide, so its column
// needs 608px; the list takes 380px and the gap 20px. It has 11 steps: 406px
// tall at SEQ_MIN_ROW, so at 0.8 it needs 325px. jsdom has no layout, so the
// legend and bar take only their 44px of margins. Beside the list, the rows
// close up to fit before the diagram shrinks.
{
  const screen = { width: 1010, height: 800 };
  const { dom, doc, errors } = await load("request-path.html", "", win => {
    Object.defineProperty(win, "innerWidth", { get: () => screen.width });
    Object.defineProperty(win, "innerHeight", { get: () => screen.height });
    const base = Object.getOwnPropertyDescriptor(win.Element.prototype, "clientWidth");
    Object.defineProperty(win.HTMLElement.prototype, "clientWidth", {
      get() { return this.classList.contains("seqcols") ? screen.width : base.get.call(this); },
    });
  });
  const cols = doc.querySelector(".seqcols");
  const resize = (width, height) => {
    Object.assign(screen, { width, height });
    dom.window.dispatchEvent(new dom.window.Event("resize"));
  };
  const state = () => `${cols.classList.contains("side") ? "side by side" : "stacked"}, ${doc.querySelector("#seq svg").getAttribute("viewBox")}`;
  const check2 = (side, height, label) => check(cols.classList.contains("side") === side && +doc.querySelector("#seq svg").getAttribute("viewBox").split(" ")[3] === height,
    `layout: ${label} is ${state()}, want ${side ? "side by side" : "stacked"} and ${height} tall`);
  check2(true, 538, "a 1010x800 screen");
  resize(1010, 500);
  check2(true, 450, "a 1010x500 screen");
  resize(1010, 369);
  check2(true, 406, "a 1010x369 screen");
  resize(1010, 368);
  check2(false, 538, "a 1010x368 screen");
  resize(1000, 800);
  check2(false, 538, "a 1000x800 screen");
  check(errors.length === 0, `layout: script errors: ${errors.join("; ")}`);
  dom.window.close();
}

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("All smoke checks passed.");
