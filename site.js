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
  return { draw, reset() { i = 0; draw(); }, get index() { return i; } };
}
