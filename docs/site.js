// Shared page behavior: tabs that follow the URL hash, and step-throughs.

// Tabs: each button in #tabs names a <section> in <main> by data-tab.
// onShow, if given, runs with the tab id after a tab becomes visible.
function setupTabs(onShow) {
  const buttons = document.querySelectorAll("#tabs button");
  function show(id) {
    buttons.forEach(b => b.classList.toggle("active", b.dataset.tab === id));
    document.querySelectorAll("main > section").forEach(s => s.classList.toggle("active", s.id === id));
    if (onShow) onShow(id);
  }
  buttons.forEach(b => b.addEventListener("click", () => {
    show(b.dataset.tab);
    try {
      history.replaceState(null, "", "#" + b.dataset.tab);
    } catch (e) {
      // A page opened from file:// has an opaque origin, where some browsers
      // refuse replaceState. The tab still works; only the URL keeps its hash.
      if (e.name !== "SecurityError") throw e;
    }
  }));
  // Open the tab named in the URL hash, e.g. page.html#glossary.
  function fromHash() {
    const id = location.hash.slice(1);
    if ([...buttons].some(b => b.dataset.tab === id)) show(id);
  }
  window.addEventListener("hashchange", fromHash);
  fromHash();
}

// A step-through over a list. render(index) draws the current step;
// prev and next are button elements; info shows "step i of n".
function setupStepper({ count, render, prev, next, info, label }) {
  let i = 0;
  function draw() {
    render(i, k => { i = k; draw(); });
    if (info) info.textContent = (label ? label() + ": " : "") + "step " + (i + 1) + " of " + count();
    prev.disabled = i === 0;
    next.disabled = i === count() - 1;
  }
  prev.addEventListener("click", () => { if (i > 0) { i--; draw(); } });
  next.addEventListener("click", () => { if (i < count() - 1) { i++; draw(); } });
  return { draw, go(k) { i = k; draw(); }, reset() { i = 0; draw(); }, get index() { return i; } };
}

// The page holds each sequence as a list. Each <li> is one message, with
// data-from and data-to naming lanes and data-alt marking an alternative
// outcome. The arrow label is data-label, or the text of the item's .label.
function readMessages(items) {
  return items.map(li => ({
    from: li.dataset.from,
    to: li.dataset.to,
    alt: "alt" in li.dataset,
    label: li.dataset.label ?? li.querySelector(".label").textContent,
  }));
}

// A step-through over a sequence diagram and the step list it is read from.
// Clicking an arrow or a step selects it.
function setupSequenceList({ list, diagram, lanes, title, prev, next, info }) {
  const items = [...list.children];
  const msgs = readMessages(items);
  list.classList.add("live");
  const layout = setupSequenceLayout({ diagram, prev, list, rows: msgs.length, lanes: lanes.length });
  const stepper = setupStepper({
    count: () => items.length, prev, next, info,
    render(i, go) {
      drawSequence(diagram, { lanes, msgs, cur: i, pick: go, title, fit: layout.fit(), row: layout.row() });
      items.forEach((li, k) => li.classList.toggle("cur", k === i));
      layout.show(items[i], i);
    },
  });
  items.forEach((li, k) => li.addEventListener("click", e => { if (!e.target.closest("a")) stepper.go(k); }));
  layout.onResize(stepper.draw);
  stepper.draw();
  return stepper;
}

// Lays out a sequence step-through. The script moves the diagram, its legend
// and its Prev/Next bar into one column and the step list into another. When
// the diagram fits beside the list, the columns sit side by side (.side) and
// the diagram column is sticky. Otherwise they stack, and a panel under the
// diagram shows a copy of the current step until the list comes on screen.
// Side by side, the diagram's rows close up from SEQ_ROW to SEQ_MIN_ROW, and
// then it shrinks, to fit the screen's height, so only the page scrolls. It
// sits beside the list only if that leaves its text at SEQ_MIN_SCALE or more.
// rows and lanes are the most any of its sequences has.
const SEQ_MIN_SCALE = 0.8, SEQ_MIN_ROW = 30, SEQ_LIST = [380, 0.3, 440], SEQ_COL_GAP = 20;
function setupSequenceLayout({ diagram, prev, list, rows, lanes }) {
  const el = (cls, tag = "div") => Object.assign(document.createElement(tag), { className: cls });
  const cols = el("seqcols"), fig = el("seqfig"), dock = el("seqdock"), now = el("stepnow"), side = el("seqside");
  now.setAttribute("aria-live", "polite");
  const legend = diagram.previousElementSibling?.matches(".legend") ? diagram.previousElementSibling : null;
  (legend || diagram).before(cols);
  dock.append(prev.closest(".bar"), now);
  fig.append(...[legend, diagram, dock].filter(Boolean));
  side.append(list);
  cols.append(fig, side);

  const nav = document.querySelector("nav"), bar = prev.closest(".bar");
  const navHeight = () => document.documentElement.style.setProperty("--nav-h", (nav ? nav.offsetHeight : 0) + "px");
  let row = SEQ_ROW, draw = null;
  // Chooses the layout and the row height. The diagram column is what the
  // list leaves; its height is the screen below the tab bar, less the
  // legend, the Prev/Next bar and their margins. Returns whether the row
  // height changed.
  function choose() {
    const [min, part, max] = SEQ_LIST;
    const width = cols.clientWidth - SEQ_COL_GAP - Math.min(Math.max(min, innerWidth * part), max);
    const room = innerHeight - (nav ? nav.offsetHeight : 0) - (legend ? legend.offsetHeight + 12 : 0) - bar.offsetHeight - 32;
    const fits = width >= (SEQ_SIDE * 2 + MIN_GAP * (lanes - 1)) * SEQ_MIN_SCALE && room >= seqHeight(rows, SEQ_MIN_ROW) * SEQ_MIN_SCALE;
    cols.classList.toggle("side", fits);
    cols.style.setProperty("--seq-room", Math.max(room, 0) + "px");
    const was = row;
    row = fits ? Math.max(SEQ_MIN_ROW, Math.min(SEQ_ROW, Math.floor((room - seqHeight(rows, 0)) / rows))) : SEQ_ROW;
    return row !== was;
  }
  // Stacked, the panel is hidden once the list is on screen. It then sits
  // just above the list, so the list moves up into its place.
  function listInView() {
    cols.classList.toggle("listin", !wide() && side.getBoundingClientRect().top < innerHeight);
  }
  navHeight();
  window.addEventListener("resize", () => {
    navHeight();
    if (choose() && draw) draw();
    listInView();
  });
  window.addEventListener("scroll", listInView, { passive: true });
  const wide = () => cols.classList.contains("side");
  const smooth = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  let shown = null, fromList = null;
  // A click in the list notes where the clicked step was. On a narrow screen
  // the panel above the list changes height, and the step is kept in place.
  side.addEventListener("click", e => {
    const li = e.target.closest("li");
    fromList = li && { top: li.getBoundingClientRect().top };
    setTimeout(() => { fromList = null; });
  }, true);

  // Brings the current step into view after it changes: the arrow inside the
  // diagram, and the list item on a wide screen. On a narrow screen the page
  // scrolls to the arrow only when the diagram is on screen and the change
  // came from the diagram or the Prev and Next buttons.
  function reveal(li) {
    const arrow = diagram.querySelector(".msg.cur");
    if (!arrow) return;
    const a = arrow.getBoundingClientRect(), t = arrow.querySelector("text").getBoundingClientRect();
    const d = diagram.getBoundingClientRect();
    const top = nav ? nav.getBoundingClientRect().bottom : 0, bottom = dock.getBoundingClientRect().top;
    // Sideways, show the whole arrow if it fits, else all of its label, else
    // the middle of its label.
    const left = d.left + diagram.clientLeft, right = left + diagram.clientWidth;
    let dx = 0;
    if (a.left < left || a.right > right) {
      const l = left + 16, r = right - 16;
      if (a.width <= r - l) dx = a.left < l ? a.left - l : a.right - r;
      else if (t.width <= r - l) dx = Math.min(Math.max(a.left - l, t.right - r), t.left - l);
      else dx = (t.left + t.right - l - r) / 2;
    }
    if (wide()) {
      if (dx) diagram.scrollBy({ left: dx, behavior: smooth() });
      // The whole diagram is on screen once its column sticks under the tab
      // bar. Until then, if the arrow is cut off, the page scrolls the column
      // up to the tab bar, and far enough to show the list item.
      const f = fig.getBoundingClientRect(), l = li.getBoundingClientRect();
      const s = (a.top < top || a.bottom > innerHeight) && f.top > top ? f.top - top : 0;
      if (s) window.scrollBy({ top: Math.max(s, Math.min(l.bottom + 8 - innerHeight, l.top - top - 8)), behavior: smooth() });
      else li.scrollIntoView?.({ block: "nearest", behavior: smooth() });
      return;
    }
    if (dx) diagram.scrollBy({ left: dx, behavior: smooth() });
    if (fromList) {
      const moved = li.getBoundingClientRect().top - fromList.top;
      if (moved) window.scrollBy(0, moved);
      li.scrollIntoView?.({ block: "nearest", behavior: smooth() });
      return;
    }
    if (d.bottom <= top || d.top >= bottom || bottom - top < a.height * 3) return;
    if (a.top < top) window.scrollBy({ top: a.top - top - 8, behavior: smooth() });
    else if (a.bottom > bottom) window.scrollBy({ top: a.bottom - bottom + 8, behavior: smooth() });
  }

  return {
    // The width the diagram has. A hidden tab has none yet; it is drawn
    // again when it is shown.
    fit() {
      choose();
      listInView();
      return diagram.clientWidth || undefined;
    },
    // The row height for the diagram.
    row: () => row,
    show(li, k) {
      // A redraw of the same step, as on a resize, keeps the panel, so a
      // focused link in it keeps focus.
      if (li === shown) return;
      const num = el("num", "span");
      num.textContent = k + 1 + ".";
      now.replaceChildren(num, ...[...li.childNodes].map(n => n.cloneNode(true)));
      // The step's links are also in the list, so Tab skips these copies.
      now.querySelectorAll("a").forEach(a => { a.tabIndex = -1; });
      // Only a new step in the same list scrolls; a new sequence starts in place.
      if (shown && li.parentNode === shown.parentNode) reveal(li);
      shown = li;
    },
    // Draws again when the diagram column changes width, as when the window
    // is resized or a hidden tab is shown.
    onResize(redraw) {
      draw = redraw;
      if (!window.ResizeObserver) return;
      let width = fig.offsetWidth;
      new ResizeObserver(() => {
        if (fig.offsetWidth === width) return;
        width = fig.offsetWidth;
        redraw();
      }).observe(fig);
    },
  };
}

// Draws a sequence diagram into el as inline SVG. lanes is a list of
// { id, label, sub }; msgs is a list of { from, to, label, alt }, top to
// bottom. A message with from === to is a step inside one lane. The message
// at index cur is highlighted, and clicking a message calls pick(index).
// Given fit, the width in pixels the diagram has, the lanes close up to as
// little as MIN_GAP so it fits without shrinking its text, but never so far
// that a label runs out of the diagram or a lane name out of its box. Its
// text then shrinks to no less than 90%; past that it scrolls sideways.
const SEQ_SIDE = 80, SEQ_TOP = 66, SEQ_ROW = 42, MIN_GAP = 120, fittedGaps = new WeakMap();
const seqHeight = (rows, row = SEQ_ROW) => SEQ_TOP + row * rows + 10;
function drawSequence(el, opts) {
  const { lanes, msgs, gap = 150, fit } = opts;
  if (!fit) return renderSequence(el, opts);
  const known = fittedGaps.get(msgs);
  if (known && known.fit === fit) return renderSequence(el, { ...opts, gap: known.gap });
  let g = Math.max(MIN_GAP, Math.min(gap, Math.floor((fit - SEQ_SIDE * 2) / Math.max(lanes.length - 1, 1))));
  for (;;) {
    renderSequence(el, { ...opts, gap: g });
    if (g >= gap || labelsFit(el.querySelector("svg"))) break;
    g = Math.min(g + 10, gap);
  }
  fittedGaps.set(msgs, { fit, gap: g });
}

// Whether each label of a drawn diagram is inside it, and each lane name
// inside its box. Labels are measured bold, as the current step's label is.
function labelsFit(svg) {
  if (!svg.getBBox) return true;
  svg.classList.add("measure");
  const W = svg.viewBox.baseVal.width, boxW = +svg.querySelector(".lanebox").getAttribute("width");
  const ok = [...svg.querySelectorAll("text")].every(t => {
    const b = t.getBBox();
    return b.x >= 0 && b.x + b.width <= W && (!t.matches(".lane, .lanesub") || b.width <= boxW - 8);
  });
  svg.classList.remove("measure");
  return ok;
}

function renderSequence(el, { lanes, msgs, cur, pick, title, gap = 150, minWidth = 760, fit, row = SEQ_ROW }) {
  const side = SEQ_SIDE, top = SEQ_TOP, boxW = Math.min(gap - 10, 150);
  // Marker IDs are per diagram: a page can have one diagram on each of two
  // tabs, and a marker inside a hidden tab doesn't render.
  const mark = "seq-" + el.id + "-";
  const x = {};
  lanes.forEach((l, i) => { x[l.id] = side + i * gap; });
  const W = side * 2 + gap * (lanes.length - 1);
  const H = seqHeight(msgs.length, row);
  if (fit) minWidth = Math.round(W * 0.9);
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  let s = `<svg class="seq" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMinYMin meet" style="min-width:${minWidth}px; max-width:${Math.round(W * 1.1)}px" role="img" aria-label="${esc(title || "Sequence diagram")}">
    <defs>${["head", "head-alt", "head-cur"].map(c =>
      `<marker id="${mark}${c}" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="11" orient="auto-start-reverse"><path class="${c}" d="M0,0 L10,5 L0,10 z"/></marker>`).join("")}</defs>`;
  for (const l of lanes) {
    s += `<line class="life" x1="${x[l.id]}" y1="50" x2="${x[l.id]}" y2="${H - 4}"/>
      <rect class="lanebox" x="${x[l.id] - boxW / 2}" y="6" width="${boxW}" height="44" rx="6"/>
      <text class="lane" x="${x[l.id]}" y="${l.sub ? 24 : 32}">${esc(l.label)}</text>` +
      (l.sub ? `<text class="lanesub" x="${x[l.id]}" y="41">${esc(l.sub)}</text>` : "");
  }
  msgs.forEach((m, k) => {
    const y = top + k * row + 22, x1 = x[m.from], x2 = x[m.to], dir = x2 > x1 ? 1 : -1;
    const cls = "msg" + (m.alt ? " alt" : "") + (k === cur ? " cur" : "");
    const head = k === cur ? "head-cur" : m.alt ? "head-alt" : "head";
    if (x1 === x2) {
      s += `<g class="${cls}" data-k="${k}">
        <rect class="hit" x="${x1 - 8}" y="${y + 16 - row}" width="${gap - 16}" height="${row}"/>
        <path d="M${x1 + 3},${y - 12} h28 v14 h-25" fill="none" marker-end="url(#${mark}${head})"/>
        <text class="self" x="${x1 + 38}" y="${y - 1}"><tspan class="num">${k + 1}</tspan> ${esc(m.label)}</text>
      </g>`;
      return;
    }
    s += `<g class="${cls}" data-k="${k}">
      <rect class="hit" x="${Math.min(x1, x2) - 8}" y="${y + 16 - row}" width="${Math.abs(x2 - x1) + 16}" height="${row}"/>
      <line x1="${x1 + 3 * dir}" y1="${y}" x2="${x2 - 3 * dir}" y2="${y}" marker-end="url(#${mark}${head})"/>
      <text x="${(x1 + x2) / 2}" y="${y - 7}"><tspan class="num">${k + 1}</tspan> ${esc(m.label)}</text>
    </g>`;
  });
  el.innerHTML = s + "</svg>";
  el.querySelectorAll(".msg").forEach(g => g.addEventListener("click", () => pick(+g.dataset.k)));
}

// A component map: each .box in root is one group, and each .cdef in a box
// one component, with an h3 name, a .badge, a p and a ul of code links.
// colors maps each data-kind to the color of the component's dot. The .cdef
// sections become buttons, and clicking one shows it in the detail element.
// Returns the components by id, the groups, and a function that makes
// another button (or, when small, a span) for a component.
function setupComponentMap({ root, detail, colors }) {
  const comps = {};
  const groups = [...root.querySelectorAll(":scope > .box")].map(box => ({
    group: box.dataset.group,
    title: box.querySelector(".title").innerHTML,
    ids: [...box.querySelectorAll(".cdef")].map(d => {
      comps[d.dataset.id] = {
        name: d.querySelector("h3").innerHTML,
        kind: d.dataset.kind,
        badge: d.querySelector(".badge").outerHTML,
        what: d.querySelector("p").innerHTML,
        where: d.querySelector("ul").innerHTML,
      };
      return d.dataset.id;
    }),
  }));
  function show(id) {
    const c = comps[id];
    root.querySelectorAll(".comp").forEach(e => e.classList.toggle("sel", e.dataset.id === id));
    detail.innerHTML = `<h3>${c.name}</h3>${c.badge}<p>${c.what}</p><b>Where</b><ul>${c.where}</ul>`;
  }
  function button(id, small) {
    const el = document.createElement(small ? "span" : "button");
    el.className = "comp";
    el.dataset.id = id;
    el.innerHTML = `<span class="dot" style="background:${colors[comps[id].kind]}"></span>${comps[id].name}`;
    if (!small) el.addEventListener("click", () => show(id));
    return el;
  }
  root.querySelectorAll(".cdef").forEach(d => d.replaceWith(button(d.dataset.id, false)));
  return { comps, groups, button };
}

// Several sequences on one tab. Each section in lists is one sequence: a
// heading, and a .steps list read as in setupSequenceList. Its data-lanes
// names its lanes, which lanes maps to { id, label, sub }. bar gets one button
// per sequence, and only the chosen sequence's section is shown.
function setupSequenceSet({ lists, bar, diagram, lanes, prev, next, info, title, gap, minWidth }) {
  const seqs = [...lists.children].map(sec => {
    const items = [...sec.querySelector("ol").children];
    return {
      sec, items, msgs: readMessages(items),
      name: sec.querySelector("h2, h3").textContent,
      lanes: sec.dataset.lanes.split(" ").map(id => lanes[id]),
    };
  });
  let seq = seqs[0];
  // The layout is chosen for the longest sequence, so it doesn't change
  // when the reader switches sequence.
  const layout = setupSequenceLayout({ diagram, prev, list: lists, rows: Math.max(...seqs.map(q => q.msgs.length)), lanes: Math.max(...seqs.map(q => q.lanes.length)) });
  const stepper = setupStepper({
    count: () => seq.items.length, prev, next, info, label: () => seq.name,
    render(i, go) {
      seqs.forEach(q => { q.sec.hidden = q !== seq; });
      drawSequence(diagram, { lanes: seq.lanes, msgs: seq.msgs, cur: i, pick: go, title: title(seq.name), gap, minWidth, fit: layout.fit(), row: layout.row() });
      seqs.forEach(q => q.items.forEach((li, k) => li.classList.toggle("cur", q === seq && k === i)));
      layout.show(seq.items[i], i);
    },
  });
  layout.onResize(stepper.draw);
  for (const q of seqs) {
    q.sec.querySelector("h2, h3").hidden = true;
    q.sec.querySelector("ol").classList.add("live");
    q.items.forEach((li, k) => li.addEventListener("click", e => { if (!e.target.closest("a")) stepper.go(k); }));
  }
  function drawBar() {
    bar.innerHTML = "";
    for (const q of seqs) {
      const b = document.createElement("button");
      b.className = "btn" + (q === seq ? " active" : "");
      b.textContent = q.name;
      b.addEventListener("click", () => { seq = q; drawBar(); stepper.reset(); });
      bar.appendChild(b);
    }
  }
  drawBar();
  stepper.draw();
  return stepper;
}
