/** One tooltip for every control with `data-tip`, as Kira draws them (its Radix Tooltip, read 2026-11-20):
 * opens 500ms after the pointer settles on the control (at once if another tooltip closed under 300ms ago, and when the
 * control gets keyboard focus), sits 4px below it — above it when there's no room — and fades in over .5s
 * (cubic-bezier(.16,1,.3,1)). It's drawn in its own layer on top of the page, so scrolling panes never clip it.
 * Black, 4px corners, 4px 8px padding, 12px/16px white text, at most 160px wide. */

const OPEN_DELAY = 500;
const SKIP_DELAY = 300;
const OFFSET = 4;
const EDGE = 8;

let tip: HTMLDivElement | null = null;
let target: HTMLElement | null = null;
let timer: number | undefined;
let lastClosed = 0;

function layer(): HTMLDivElement {
  if (!tip) {
    tip = document.createElement("div");
    tip.className = "kira-tip";
    tip.setAttribute("role", "tooltip");
    tip.id = "kira-tip";
    document.body.appendChild(tip);
  }
  return tip;
}

function place(el: HTMLElement) {
  const t = layer();
  const r = el.getBoundingClientRect();
  const w = t.offsetWidth;
  const h = t.offsetHeight;
  // data-tip-side="left": beside the control, as Kira' collapsed side-panel rail shows its tooltips.
  if (el.getAttribute("data-tip-side") === "left" && r.left - OFFSET - w > EDGE) {
    const y = Math.min(Math.max(r.top + r.height / 2 - h / 2, EDGE), window.innerHeight - h - EDGE);
    t.style.transform = `translate(${Math.round(r.left - OFFSET - w)}px, ${Math.round(y)}px)`;
    return;
  }
  let top = r.bottom + OFFSET;
  if (top + h > window.innerHeight - EDGE && r.top - OFFSET - h > EDGE) top = r.top - OFFSET - h;
  const left = Math.min(Math.max(r.left + r.width / 2 - w / 2, EDGE), window.innerWidth - w - EDGE);
  t.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
}

/** `data-tip-sub` adds a second, smaller grey line (Kira' chart tooltips: the amount, then the month in 9px #cecece). */
function fill(t: HTMLDivElement, el: HTMLElement, text: string) {
  const sub = el.getAttribute("data-tip-sub");
  if (!sub) {
    t.textContent = text;
    return;
  }
  const top = document.createElement("div");
  top.textContent = text;
  const bottom = document.createElement("div");
  bottom.className = "kira-tip-sub";
  bottom.textContent = sub;
  const box = document.createElement("div");
  box.append(top, bottom);
  t.replaceChildren(box);
}

function show(el: HTMLElement, delayed: boolean) {
  const text = el.getAttribute("data-tip");
  if (!text || !el.isConnected) return;
  const t = layer();
  fill(t, el, text);
  t.dataset.state = delayed ? "delayed-open" : "instant-open";
  t.hidden = false;
  place(el);
  el.setAttribute("aria-describedby", "kira-tip");
}

function hide() {
  window.clearTimeout(timer);
  timer = undefined;
  if (tip && !tip.hidden) {
    tip.hidden = true;
    lastClosed = Date.now();
  }
  target?.removeAttribute("aria-describedby");
  target = null;
}

function arm(el: HTMLElement, immediate = false) {
  if (el === target) return;
  hide();
  target = el;
  if (immediate || Date.now() - lastClosed < SKIP_DELAY) show(el, false);
  else timer = window.setTimeout(() => target === el && show(el, true), OPEN_DELAY);
}

const tipOf = (n: EventTarget | null) => (n instanceof Element ? (n.closest("[data-tip]") as HTMLElement | null) : null);

export function installTooltips() {
  document.addEventListener("pointerover", (e) => {
    const el = tipOf(e.target);
    if (el && (e as PointerEvent).pointerType !== "touch") arm(el);
    else if (!el && target) hide();
  });
  document.addEventListener("pointerout", (e) => {
    const from = tipOf(e.target);
    const to = tipOf((e as PointerEvent).relatedTarget);
    if (from && from === target && to !== from) hide();
  });
  document.addEventListener("focusin", (e) => {
    const el = tipOf(e.target);
    if (el && el.matches(":focus-visible")) arm(el, true);
  });
  document.addEventListener("focusout", () => target && hide());
  document.addEventListener("pointerdown", () => target && hide(), true);
  document.addEventListener("keydown", (e) => e.key === "Escape" && hide());
  window.addEventListener("scroll", () => target && hide(), true);
  window.addEventListener("resize", () => target && hide());
  // A control that disappears (its row closed, its panel hidden) takes its tooltip with it.
  new MutationObserver((records) => {
    if (target && !target.isConnected) {
      hide();
      return;
    }
    // A control that changes its tip while it's showing (a chart following the pointer) updates the open tooltip.
    if (target && tip && !tip.hidden && records.some((r) => r.type === "attributes" && r.target === target)) {
      const text = target.getAttribute("data-tip");
      if (!text) hide();
      else {
        fill(tip, target, text);
        place(target);
      }
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-tip", "data-tip-sub"] });
}
