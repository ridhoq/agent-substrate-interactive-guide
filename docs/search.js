// Search for the guide. Adds a search box to each page's header. On first use
// it reads the page list from llms.txt, fetches and parses each page, and keeps
// the entries while the page is open. There is no index file to build.
(function () {
  // Elements that become entries, and the ones whose text already belongs to
  // an entry for the element around them.
  const ITEMS = "h2, h3, h4, summary, .cdef, li, dt, figcaption, tr, p, .callout";
  const OWNERS = ".cdef, li, dd, tr, .callout, summary, figcaption, .cards";
  // Where the plain text at the start of an element ends.
  const STOP = ".cite, .extra, .why, .where, div, p, ul, ol, svg";
  // Score for a word found in an entry's name, by kind. Prose scores 2 and a
  // code path 1.
  const NAME = { title: 10, tab: 8, head: 7, comp: 7, term: 6, step: 4, row: 3, body: 3 };
  const clean = s => s.replace(/\s+/g, " ").trim();

  // The text of el without its code links.
  function prose(el) {
    if (!el) return "";
    const c = el.cloneNode(true);
    c.querySelectorAll(".cite, svg, script").forEach(e => e.remove());
    // A step's arrow label runs into its explanation without one.
    c.querySelectorAll(".label").forEach(e => { if (!/[.:?!]$/.test(clean(e.textContent))) e.after(":"); });
    c.querySelectorAll("div, p, li, dd, td, th, br").forEach(e => e.before(" "));
    return clean(c.textContent);
  }
  const code = el => el ? [...el.querySelectorAll("a.cite")].map(a => a.textContent).join(" ") : "";

  // The first words of el, for a text fragment that scrolls to it. Only text
  // before the first code link or nested block, so the words are contiguous.
  function lead(el) {
    let s = "";
    for (const n of el?.childNodes || []) {
      if (n.nodeType === 1 && n.matches(STOP)) break;
      if (n.nodeType === 1 && n.matches(".tag") && !s.trim()) continue;
      s += n.textContent;
    }
    const words = clean(s).split(" ");
    return words.length > 1 ? words.slice(0, 6).join(" ") : "";
  }
  const fragment = s => ":~:text=" + encodeURIComponent(s).replace(/-/g, "%2D");

  // Turns one page into entries: { h: link, t: page title, tl: tab label,
  // w: where in the tab, k: kind, n: name, x: prose, c: code paths }.
  function parse(doc, file) {
    const title = clean(doc.querySelector("h1")?.textContent || doc.title);
    const tabs = {};
    doc.querySelectorAll("#tabs button").forEach(b => { tabs[b.dataset.tab] = clean(b.textContent); });
    const out = [{ h: file, t: title, k: "title", n: title, x: prose(doc.querySelector("header > p:not(.readfirst)")) }];
    for (const sec of doc.querySelectorAll("main > section")) {
      const tab = sec.id, tl = tabs[tab] || "";
      let hash = tab, head = "";
      const add = (k, el, e) => {
        const f = el ? lead(el) : "";
        const h = file + (hash || f ? "#" + hash : "") + (f ? fragment(f) : "");
        out.push({ h, t: title, tl, w: head, k, ...e });
      };
      if (tl) add("tab", null, { n: tl });
      for (const el of sec.querySelectorAll(ITEMS)) {
        const owner = el.parentElement.closest(OWNERS);
        if (owner && sec.contains(owner)) continue;
        if (/^(H\d|SUMMARY)$/.test(el.tagName)) {
          if (el.id && !tab) hash = el.id;
          head = prose(el);
          if (head !== tl) add("head", el, { n: head });
        } else if (el.matches(".cdef")) {
          const h3 = el.querySelector("h3"), n = prose(h3);
          add("comp", h3, { w: n, n, x: prose(el.querySelector("p")), c: code(el) });
        } else if (el.tagName === "LI" && el.parentElement.tagName === "OL") {
          const box = el.closest("section"), seq = box !== sec ? prose(box.querySelector("h2, h3")) : "";
          const num = [...el.parentElement.children].indexOf(el) + 1;
          add("step", el, { w: (seq ? seq + ", step " : "Step ") + num, n: el.dataset.label || prose(el.querySelector(".label")), x: prose(el), c: code(el) });
        } else if (el.tagName === "DT") {
          const dd = el.nextElementSibling, n = prose(el);
          add("term", dd, { w: n, n, x: prose(dd), c: code(dd) });
        } else if (el.tagName === "TR") {
          const cells = [...el.cells];
          if (cells.every(c => c.tagName === "TH")) continue;
          add("row", cells.find(lead), { x: cells.map(prose).join(" · "), c: code(el) });
        } else {
          const x = prose(el);
          if (x) add("body", el, { x, c: code(el) });
        }
      }
    }
    return out;
  }

  // Every query word must match the start of a word; all but the last (while
  // the user is still typing it) must match a whole word.
  function terms(query) {
    const words = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const typing = /[a-z0-9]$/i.test(query);
    return {
      res: words.map((w, i) => new RegExp("(?<![a-z0-9])" + w + (i < words.length - 1 || !typing ? "(?![a-z0-9])" : ""), "i")),
      mark: words.length ? new RegExp("(?<![a-z0-9])(?:" + words.join("|") + ")", "gi") : null,
    };
  }

  function search(entries, query, max = 10) {
    const { res } = terms(query);
    if (!res.length) return [];
    const hits = [];
    entries.forEach((e, i) => {
      let score = 0;
      for (const re of res) {
        const s = Math.max(re.test(e.n || "") ? NAME[e.k] : 0, re.test(e.x || "") ? 2 : 0, re.test(e.c || "") ? 1 : 0);
        if (!s) return;
        score += s;
      }
      hits.push({ e, i, score });
    });
    hits.sort((a, b) => b.score - a.score || NAME[b.e.k] - NAME[a.e.k] || (a.e.x || "").length - (b.e.x || "").length || a.i - b.i);
    return hits.slice(0, max).map(h => h.e);
  }

  // A short piece of the entry's text around the first match.
  function snippet(e, mark) {
    const src = [e.x, e.c, e.n].find(s => s && s.search(mark) >= 0) || e.x || e.n;
    const at = src.search(mark), from = at > 50 ? src.indexOf(" ", at - 50) + 1 : 0;
    if (src.length <= from + 160) return (from ? "… " : "") + src.slice(from);
    const to = src.lastIndexOf(" ", from + 160);
    return (from ? "… " : "") + src.slice(from, to > at ? to : from + 160) + " …";
  }

  // Reads the page list from llms.txt: each "- [title](url)" line names a page.
  async function load(base = location.href) {
    const get = async path => {
      const r = await fetch(new URL(path, base));
      if (!r.ok) throw new Error(`${r.status} ${path}`);
      return r.text();
    };
    const urls = [...(await get("llms.txt")).matchAll(/^- \[[^\]]*\]\(([^)]+)\)/gm)];
    const files = [...new Set(urls.map(m => new URL(m[1]).pathname.split("/").pop() || "index.html"))].filter(f => f.endsWith(".html"));
    const parser = new DOMParser();
    return (await Promise.all(files.map(async f => parse(parser.parseFromString(await get(f), "text/html"), f)))).flat();
  }

  // A failed load is dropped, so the next query fetches again.
  let index;
  function getIndex() {
    if (!index) {
      const p = index = load();
      p.catch(() => { if (index === p) index = null; });
    }
    return index;
  }

  function ui() {
    const header = document.querySelector("header");
    if (!header) return;
    const form = document.createElement("form");
    form.className = "search";
    form.setAttribute("role", "search");
    form.innerHTML = '<label class="search-label" for="search-q">Search the guide</label>' +
      '<input id="search-q" type="search" placeholder="Search (press /)" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="search-results">' +
      '<div class="search-panel" hidden><p class="search-msg" role="status"></p><div id="search-results" role="listbox" aria-label="Results"></div></div>';
    header.prepend(form);
    const input = form.querySelector("input"), panel = form.querySelector(".search-panel");
    const msg = panel.firstChild, list = panel.lastChild, hits = list.children;
    // shown is the query the listed results are for. back is the scroll
    // position before / moved to the box.
    let sel = -1, timer, ready = false, shown = null, back = null;
    const open = on => { panel.hidden = !on; input.setAttribute("aria-expanded", on); };
    const inside = () => form.contains(document.activeElement);
    function select(k) {
      sel = k;
      [...hits].forEach((a, j) => a.setAttribute("aria-selected", j === k));
      if (k < 0) return input.removeAttribute("aria-activedescendant");
      input.setAttribute("aria-activedescendant", hits[k].id);
      hits[k].scrollIntoView({ block: "nearest" });
    }
    function reset() {
      clearTimeout(timer);
      shown = null;
      msg.textContent = "";
      list.replaceChildren();
      select(-1);
      open(false);
    }
    async function run() {
      const q = input.value;
      if (!q.trim()) return reset();
      if (!inside()) return;
      open(true);
      if (!ready) msg.textContent = "Loading the pages.";
      let entries;
      try {
        entries = await getIndex();
        ready = true;
      } catch (e) {
        if (input.value !== q) return;
        shown = null;
        list.replaceChildren();
        select(-1);
        msg.textContent = location.protocol === "file:"
          ? "Search needs the site served over HTTP, such as the GitHub Pages site or python3 -m http.server --directory docs."
          : "Couldn't load the pages. Try again.";
        return;
      }
      if (input.value !== q) return;
      const found = search(entries, q), { mark } = terms(q);
      msg.textContent = found.length ? "" : "No results.";
      list.replaceChildren(...found.map((e, k) => {
        const a = document.createElement("a"), path = document.createElement("span"), snip = document.createElement("span");
        Object.assign(a, { href: e.h, id: "search-hit-" + k, className: "search-hit" });
        a.setAttribute("role", "option");
        path.className = "search-path";
        path.textContent = [e.t, e.tl, e.w].filter((s, j, all) => s && s !== all[j - 1]).join(" › ");
        snip.className = "search-snip";
        const text = snippet(e, mark);
        let last = 0;
        for (const m of text.matchAll(mark)) {
          snip.append(text.slice(last, m.index), Object.assign(document.createElement("mark"), { textContent: m[0] }));
          last = m.index + m[0].length;
        }
        snip.append(text.slice(last));
        a.append(path, snip);
        return a;
      }));
      shown = q;
      select(found.length ? 0 : -1);
    }
    input.addEventListener("input", () => {
      clearTimeout(timer);
      shown = null;
      if (input.value.trim()) timer = setTimeout(run, 80);
      else reset();
    });
    input.addEventListener("focus", () => {
      getIndex().catch(() => {});
      if (!input.value.trim()) return;
      if (shown === input.value) open(true);
      else run();
    });
    input.addEventListener("keydown", e => {
      e.stopPropagation(); // keep page shortcuts, such as arrow keys for steps, out of the box
      const n = hits.length;
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && n) {
        e.preventDefault();
        select(e.key === "ArrowDown" ? (sel + 1) % n : (sel <= 0 ? n : sel) - 1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (input.value) {
          input.value = "";
          return reset();
        }
        const y = back;
        input.blur();
        if (y !== null) scrollTo(0, y);
      }
    });
    // Enter opens the selected result only when the open panel lists results
    // for the text in the box. Otherwise it searches now.
    form.addEventListener("submit", e => {
      e.preventDefault();
      if (!panel.hidden && shown === input.value && hits.length) hits[Math.max(sel, 0)].click();
      else if (input.value.trim()) {
        clearTimeout(timer);
        run();
      }
    });
    // Keep focus in the box while clicking a result, so it isn't closed first.
    panel.addEventListener("mousedown", e => e.preventDefault());
    list.addEventListener("click", () => {
      back = null;
      open(false);
    });
    form.addEventListener("focusout", e => {
      if (form.contains(e.relatedTarget)) return;
      clearTimeout(timer);
      back = null;
      open(false);
    });
    document.addEventListener("keydown", e => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      back = scrollY;
      input.focus();
      input.select();
    });
  }

  window.SiteSearch = { parse, search, terms, snippet, load };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ui);
  else ui();
})();
