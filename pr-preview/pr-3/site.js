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
  const stepper = setupStepper({
    count: () => items.length, prev, next, info,
    render(i, go) {
      drawSequence(diagram, { lanes, msgs, cur: i, pick: go, title });
      items.forEach((li, k) => li.classList.toggle("cur", k === i));
    },
  });
  items.forEach((li, k) => li.addEventListener("click", e => { if (!e.target.closest("a")) stepper.go(k); }));
  stepper.draw();
  return stepper;
}

// Draws a sequence diagram into el as inline SVG. lanes is a list of
// { id, label, sub }; msgs is a list of { from, to, label, alt }, top to
// bottom. A message with from === to is a step inside one lane. The message
// at index cur is highlighted, and clicking a message calls pick(index).
function drawSequence(el, { lanes, msgs, cur, pick, title, gap = 150, minWidth = 760 }) {
  const side = 80, top = 66, row = 42, boxW = Math.min(gap - 10, 150);
  const x = {};
  lanes.forEach((l, i) => { x[l.id] = side + i * gap; });
  const W = side * 2 + gap * (lanes.length - 1);
  const H = top + row * msgs.length + 10;
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  let s = `<svg class="seq" viewBox="0 0 ${W} ${H}" style="min-width:${minWidth}px; max-width:${Math.round(W * 1.1)}px" role="img" aria-label="${esc(title || "Sequence diagram")}">
    <defs>${["head", "head-alt", "head-cur"].map(c =>
      `<marker id="seq-${c}" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="11" orient="auto-start-reverse"><path class="${c}" d="M0,0 L10,5 L0,10 z"/></marker>`).join("")}</defs>`;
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
        <rect class="hit" x="${x1 - 8}" y="${y - 26}" width="${gap - 16}" height="${row}"/>
        <path d="M${x1 + 3},${y - 12} h28 v14 h-25" fill="none" marker-end="url(#seq-${head})"/>
        <text class="self" x="${x1 + 38}" y="${y - 1}"><tspan class="num">${k + 1}</tspan> ${esc(m.label)}</text>
      </g>`;
      return;
    }
    s += `<g class="${cls}" data-k="${k}">
      <rect class="hit" x="${Math.min(x1, x2) - 8}" y="${y - 26}" width="${Math.abs(x2 - x1) + 16}" height="${row}"/>
      <line x1="${x1 + 3 * dir}" y1="${y}" x2="${x2 - 3 * dir}" y2="${y}" marker-end="url(#seq-${head})"/>
      <text x="${(x1 + x2) / 2}" y="${y - 7}"><tspan class="num">${k + 1}</tspan> ${esc(m.label)}</text>
    </g>`;
  });
  el.innerHTML = s + "</svg>";
  el.querySelectorAll(".msg").forEach(g => g.addEventListener("click", () => pick(+g.dataset.k)));
}
