// Three small chart kinds drawn as SVG with no library: a line chart (curves with bands, single runs, or points), a
// horizontal bar chart and a dot chart (one row per item on a shared axis, with reference lines). All redraw on resize;
// the line and bar charts carry a hover/keyboard tooltip.
"use strict";

const SVGNS = "http://www.w3.org/2000/svg";

function el(tag, attrs, parent) {
  const node = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

function text(parent, x, y, content, attrs) {
  const node = el("text", Object.assign({ x, y }, attrs || {}), parent);
  node.textContent = content;
  return node;
}

// Scales: linear or log10, both mapping a domain onto a pixel range.
function scale(type, domain, range) {
  const [d0, d1] = type === "log" ? domain.map(Math.log10) : domain;
  const f = (v) => range[0] + ((type === "log" ? Math.log10(v) : v) - d0) / (d1 - d0) * (range[1] - range[0]);
  f.invert = (p) => {
    const v = d0 + (p - range[0]) / (range[1] - range[0]) * (d1 - d0);
    return type === "log" ? Math.pow(10, v) : v;
  };
  return f;
}

function niceTicks(lo, hi, count) {
  const step0 = (hi - lo) / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || 10 * mag;
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) ticks.push(+v.toFixed(10));
  return ticks;
}

function logTicks(lo, hi) {
  const ticks = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
    for (const m of [1, 2, 5]) {
      const v = m * Math.pow(10, e);
      if (v >= lo - 1e-9 && v <= hi + 1e-9) ticks.push(v);
    }
  }
  return ticks;
}

const fmtTick = (v) => (Math.abs(v) >= 10000 ? (v / 1000).toLocaleString("en-US") + "K" : v.toLocaleString("en-US"));

// Fill `container` with an HTML table built with textContent only (labels may come from data files).
function fillTable(container, header, rows) {
  container.textContent = "";
  const table = document.createElement("table");
  const head = table.createTHead().insertRow();
  header.forEach((h, i) => {
    const th = document.createElement("th");
    th.textContent = h;
    if (i > 0) th.className = "n";
    head.appendChild(th);
  });
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    row.forEach((cell, i) => {
      const td = tr.insertCell();
      td.textContent = cell === null || cell === undefined ? "pending" : cell;
      if (i > 0) td.className = "n";
    });
  }
  container.appendChild(table);
}

// A group of exclusive choice buttons; returns nothing, calls onChoose(value).
function choices(container, options, current, onChoose) {
  container.textContent = "";
  const buttons = options.map(([value, label]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.setAttribute("aria-pressed", value === current ? "true" : "false");
    b.addEventListener("click", () => {
      buttons.forEach((x) => x.setAttribute("aria-pressed", "false"));
      b.setAttribute("aria-pressed", "true");
      onChoose(value);
    });
    container.appendChild(b);
    return b;
  });
}

function placeholder(svg, x, y, message) {
  const g = el("g", {}, svg);
  const t = text(g, x, y, message, { class: "placeholder", "text-anchor": "middle" });
  const box = t.getBBox();
  el("rect", { class: "placeholder-box", x: box.x - 10, y: box.y - 5, width: box.width + 20, height: box.height + 10, rx: 5 }, g);
  g.appendChild(t);
}

// Line chart. spec = {
//   series: [{id, label, color, dash, kind: "curve" | "points" | "runs", x, y, lo, hi, visible, width,
//             join (points: also draw the line), hollow (points: open circles), dashArray (own dash pattern), opacity, runs (kind "runs": [run][point]),
//             tag: {at, dy, anchor, text} a direct label in text colour next to the line at x = at}],
//   x: {type, domain, label, format}, y: {domain, label, format},
//   lines: [{y, label, color, dash}] horizontal reference lines, vlines: [{x, label, color, dash}] vertical ones,
//   marks: [{x, color, label}] ticks on the first horizontal line, annotate(svg, xs, ys, box) extra drawing,
//   empty: message shown when no visible series has data, height, narrowHeight, aria }
function lineChart(container, spec) {
  const tip = document.createElement("div");
  tip.className = "tip";
  const state = { index: null };

  function draw() {
    container.textContent = "";
    tip.style.display = "none";  // a redraw (new step, new task) never leaves an old tooltip with old values behind
    container.appendChild(tip);
    const width = Math.max(280, container.clientWidth || 600);
    const narrow = width < 520;
    const height = narrow ? (spec.narrowHeight || 260) : (spec.height || 340);
    const xfmt = spec.x.format || fmtTick;
    const yfmt = spec.y.format || ((v) => v);
    const yt = spec.y.ticks || niceTicks(spec.y.domain[0], spec.y.domain[1], narrow ? 4 : 6);
    // The left margin leaves room for the rotated axis title and the widest tick label (about 7 px per character).
    const widest = Math.max(...yt.map((v) => String(yfmt(v)).length));
    const m = { top: 14, right: narrow ? (spec.narrowRight || 14) : (spec.right || 24), bottom: 46, left: 34 + 7 * widest };
    const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", tabindex: "0", "aria-label": spec.aria || "" }, container);
    const xs = scale(spec.x.type || "linear", spec.x.domain, [m.left, width - m.right]);
    const ys = scale("linear", spec.y.domain, [height - m.bottom, m.top]);

    // Grid and axes.
    for (const v of yt) {
      el("line", { class: "gridline", x1: m.left, x2: width - m.right, y1: ys(v), y2: ys(v) }, svg);
      text(svg, m.left - 8, ys(v) + 4, yfmt(v), { "text-anchor": "end" });
    }
    let xt = (narrow && spec.x.narrowTicks) || spec.x.ticks || (spec.x.type === "log" ? logTicks(...spec.x.domain) : niceTicks(spec.x.domain[0], spec.x.domain[1], narrow ? 4 : 7));
    if (narrow && xt.length > 6 && !spec.x.narrowTicks) xt = xt.filter((_, i) => i % 2 === 0);
    el("line", { class: "axisline", x1: m.left, x2: width - m.right, y1: height - m.bottom, y2: height - m.bottom }, svg);
    for (const v of xt) text(svg, xs(v), height - m.bottom + 17, xfmt(v), { "text-anchor": "middle" });
    text(svg, (m.left + width - m.right) / 2, height - 8, spec.x.label, { "text-anchor": "middle" });
    text(svg, 12, (m.top + height - m.bottom) / 2, spec.y.label, { "text-anchor": "middle", transform: `rotate(-90 12 ${(m.top + height - m.bottom) / 2})`, class: "title-y" });

    // style, not attributes: the stylesheet's grey for .threshold would win over a stroke attribute
    const refStyle = (r) => ({ class: "threshold", style: (r.color ? `stroke: ${r.color}; stroke-width: 1.5px;` : "") + (r.dash ? "stroke-dasharray: 5 4;" : "") });
    for (const line of spec.lines || []) {
      el("line", Object.assign(refStyle(line), { x1: m.left, x2: width - m.right, y1: ys(line.y), y2: ys(line.y) }), svg);
      if (line.label && line.labelOutside) {  // in the right margin, past the end of the axis, where no curve runs
        const parts = line.label.split("\n");
        parts.forEach((t, k) => text(svg, width - m.right + 6, ys(line.y) + 4 + 13 * k - 6.5 * (parts.length - 1), t, { "text-anchor": "start", class: "ref-label",
          style: line.textColor ? `fill: ${line.textColor}` : "" }));
      } else if (line.label) {
        const [x, anchor] = line.labelX !== undefined ? [xs(line.labelX), line.labelAnchor || "middle"] : line.labelRight ? [width - m.right - 4, "end"] : [m.left + 6, "start"];
        text(svg, x, ys(line.y) + (line.labelBelow ? 15 : -6), line.label, { "text-anchor": anchor, class: "ref-label",
          style: line.textColor ? `fill: ${line.textColor}` : "" });
      }
    }
    for (const line of spec.vlines || []) {
      el("line", Object.assign(refStyle(line), { x1: xs(line.x), x2: xs(line.x), y1: m.top, y2: height - m.bottom }), svg);
      if (line.label) text(svg, xs(line.x) + 5, m.top + 10, line.label, { "text-anchor": "start", class: "ref-label" });
    }

    const inX = (v) => v >= spec.x.domain[0] && v <= spec.x.domain[1];
    const drawn = spec.series.filter((s) => s.visible && s.x && s.x.length);
    const visible = drawn.filter((s) => s.kind !== "runs");  // single runs are drawn but carry no tooltip
    const clip = el("clipPath", { id: (container.id || "c") + "-clip" }, el("defs", {}, svg));
    el("rect", { x: m.left, y: m.top - 6, width: width - m.left - m.right, height: height - m.top - m.bottom + 6 }, clip);
    const plot = el("g", { "clip-path": `url(#${clip.id})` }, svg);
    for (const s of drawn.filter((s) => s.kind === "runs")) {
      const idx = s.x.map((_, i) => i).filter((i) => inX(s.x[i]));
      for (const run of s.runs) {
        if (idx.length < 2) continue;
        el("polyline", { points: idx.map((i) => `${xs(s.x[i])},${ys(run[i])}`).join(" "), fill: "none", stroke: s.color,
          "stroke-width": 1, opacity: s.opacity || 0.18, "stroke-linejoin": "round" }, plot);
      }
    }
    for (const s of visible) {
      const idx = s.x.map((_, i) => i).filter((i) => inX(s.x[i]) && s.y[i] !== null);
      if (s.kind !== "points" && s.lo && s.hi && idx.length > 1) {
        const up = idx.map((i) => `${xs(s.x[i])},${ys(s.hi[i])}`);
        const down = idx.slice().reverse().map((i) => `${xs(s.x[i])},${ys(s.lo[i])}`);
        el("polygon", { points: up.concat(down).join(" "), fill: s.color, opacity: 0.12 }, plot);
      }
      if ((s.kind !== "points" || s.join) && idx.length > 1) {
        el("polyline", { points: idx.map((i) => `${xs(s.x[i])},${ys(s.y[i])}`).join(" "), fill: "none", stroke: s.color,
          "stroke-width": s.width || 2, "stroke-dasharray": s.dashArray || (s.dash ? "6 4" : "none"), "stroke-linejoin": "round", "stroke-linecap": "round", opacity: s.opacity || 1 }, plot);
      }
      if (s.kind === "points") {
        for (const i of idx) {
          if (s.lo && s.hi && s.lo[i] !== null && s.hi[i] !== null) {
            el("line", { x1: xs(s.x[i]), x2: xs(s.x[i]), y1: ys(s.lo[i]), y2: ys(s.hi[i]), stroke: s.color, "stroke-width": 1.5 }, plot);
            for (const v of [s.lo[i], s.hi[i]]) el("line", { x1: xs(s.x[i]) - 4, x2: xs(s.x[i]) + 4, y1: ys(v), y2: ys(v), stroke: s.color, "stroke-width": 1.5 }, plot);
          }
          el("circle", { cx: xs(s.x[i]), cy: ys(s.y[i]), r: s.r || 5, fill: s.hollow ? "var(--surface)" : s.color,
            stroke: s.hollow ? s.color : "var(--surface)", "stroke-width": 2, opacity: s.opacity || 1 }, plot);
        }
      }
    }
    const markLabels = [];
    const shown = (spec.marks || []).filter((mark) => mark.x !== null && mark.x !== undefined && spec.lines && spec.lines.length)
      .sort((a, b) => a.x - b.x);
    shown.forEach((mark, k) => {
      const y = ys(spec.lines[0].y);
      el("line", { x1: xs(mark.x), x2: xs(mark.x), y1: y - 12, y2: y + 12, stroke: mark.color, "stroke-width": 3 }, svg);
      // two ticks closer than 40 px: the left number goes to the left of its tick, the right one to the right
      const near = (j) => shown[j] && Math.abs(xs(shown[j].x) - xs(mark.x)) < 40;
      const [anchor, dx] = near(k + 1) ? ["end", -3] : near(k - 1) ? ["start", 3] : ["middle", 0];
      if (mark.label) markLabels.push(text(svg, xs(mark.x) + dx, y + 26, mark.label, { "text-anchor": anchor, class: "mark-label" }));
    });
    const overlap = (a, b) => a.x < b.x + b.width + 2 && b.x < a.x + a.width + 2 && a.y < b.y + b.height && b.y < a.y + a.height;
    const placed = markLabels.map((t) => t.getBBox());
    // Direct labels: text colour, placed next to the line at x = tag.at (on a curve: the nearest point at or before it).
    for (const s of visible) {
      if (!s.tag) continue;
      let j = -1;
      s.x.forEach((v, k) => { if (v <= s.tag.at && s.y[k] !== null) j = k; });
      if (j < 0) continue;
      const anchor = s.tag.anchor || "start";
      const g = el("g", {}, svg);
      const t = text(g, xs(s.x[j]) + (s.tag.dx || 0), ys(s.y[j]) + (s.tag.dy || -10), s.tag.text || s.label,
        { "text-anchor": anchor, class: "direct-label", style: s.textColor ? `fill: ${s.textColor}` : "" });
      let box = t.getBBox();
      if (box.x < m.left || box.x + box.width > width - m.right + 4) {  // keep the label inside the plot
        t.setAttribute("text-anchor", "start");
        t.setAttribute("x", Math.min(width - m.right - box.width, Math.max(m.left + 4, xs(s.x[j]) + 8)));
        box = t.getBBox();
      }
      // move away from the line, 16 px at a time, while the label covers a tick number or another label;
      // if it still does, the tick number gives way (the tick itself stays)
      const away = (s.tag.dy || -10) < 0 ? -16 : 16;
      for (let k = 0; k < 3 && placed.some((b) => overlap(box, b)); k++) {
        t.setAttribute("y", Number(t.getAttribute("y")) + away);
        box = t.getBBox();
      }
      markLabels.forEach((ml) => { if (overlap(box, ml.getBBox())) ml.setAttribute("visibility", "hidden"); });
      placed.push(box);
      el("rect", { x: box.x - 3, y: box.y - 1, width: box.width + 6, height: box.height + 2, class: "label-halo" }, g);
      g.appendChild(t);
    }
    if (spec.annotate) spec.annotate(svg, xs, ys, { left: m.left, right: width - m.right, top: m.top, bottom: height - m.bottom, width, height, narrow });
    const message = !visible.length ? (spec.empty || "Pending: not measured yet") : spec.pendingNote;
    if (message) placeholder(svg, (m.left + width - m.right) / 2, m.top + 0.3 * (height - m.top - m.bottom), message);

    // Hover and keyboard: a crosshair that snaps to the nearest x of any visible series.
    // spec.x.grid: the x values the crosshair may stop at (by default every x of the visible series)
    const grid = spec.x.grid || Array.from(new Set(visible.filter((s) => !s.noTip).flatMap((s) => s.x.filter(inX)))).sort((a, b) => a - b);
    const cross = el("line", { class: "crosshair", y1: m.top, y2: height - m.bottom, visibility: "hidden" }, svg);
    function show(i) {
      if (!grid.length) return;
      state.index = Math.max(0, Math.min(grid.length - 1, i));
      const x = grid[state.index];
      cross.setAttribute("x1", xs(x));
      cross.setAttribute("x2", xs(x));
      cross.setAttribute("visibility", "visible");
      tip.textContent = "";
      const head = document.createElement("div");
      head.className = "name";
      head.textContent = (spec.x.tipLabel || spec.x.label) + ": " + xfmt(x);
      tip.appendChild(head);
      const rows = [];
      for (const s of visible.filter((v) => !v.noTip)) {
        let j = s.x.indexOf(x);
        if (j < 0 && s.kind !== "points") {  // nearest point of a curve, if within half a check interval
          let best = -1;
          s.x.forEach((v, k) => { if (best < 0 || Math.abs(v - x) < Math.abs(s.x[best] - x)) best = k; });
          if (best >= 0 && Math.abs(s.x[best] - x) <= (spec.x.snap || 0)) j = best;
        }
        if (j < 0 || s.y[j] === null) continue;
        const row = document.createElement("div");
        row.className = "row";
        const key = document.createElement("span");
        key.className = "key";
        key.style.borderTopColor = s.color;
        if (s.dash) key.style.borderTopStyle = "dashed";
        const value = document.createElement("strong");
        value.textContent = yfmt(s.y[j]);
        const name = document.createElement("span");
        name.className = "name";
        name.textContent = s.label;
        row.append(key, value, name);
        rows.push([s.y[j], row]);
      }
      rows.sort((a, b) => b[0] - a[0]).forEach(([, row]) => tip.appendChild(row));  // top to bottom, as the lines lie
      tip.style.display = "block";
      if (narrow && spec.tipTopLeft) {  // spec.tipTopLeft: on a narrow chart, inside the plot at its top left corner
        tip.style.left = m.left / width * container.clientWidth + 4 + "px";
        tip.style.top = m.top / height * container.clientHeight + "px";
        return;
      }
      if (narrow) {  // a narrow chart has no room beside the cursor: the tooltip goes under the chart, full width
        tip.style.left = "0px";
        tip.style.top = container.clientHeight + 4 + "px";
        return;
      }
      const px = xs(x) / width * container.clientWidth;
      const left = px + 14 + tip.offsetWidth > container.clientWidth ? px - 14 - tip.offsetWidth : px + 14;
      // never left of the plot, so that it does not cover the axis title and the tick numbers
      tip.style.left = Math.max(m.left / width * container.clientWidth, left) + "px";
      // spec.tipBottom: just above the x axis, where the curves of a rising chart do not run, so that the tooltip
      // never covers the direct labels and the ticks near the top
      tip.style.top = spec.tipBottom ? Math.max(0, (height - m.bottom) / height * container.clientHeight - tip.offsetHeight - 8) + "px" : "10px";
    }
    function hide() {
      cross.setAttribute("visibility", "hidden");
      tip.style.display = "none";
    }
    svg.addEventListener("pointermove", (e) => {
      const rect = svg.getBoundingClientRect();
      const x = xs.invert((e.clientX - rect.left) / rect.width * width);
      let best = 0;
      grid.forEach((v, i) => { if (Math.abs(xs(v) - xs(x)) < Math.abs(xs(grid[best]) - xs(x))) best = i; });
      show(best);
      if (spec.onHover) spec.onHover(grid[best]);
    });
    svg.addEventListener("pointerleave", () => { hide(); if (spec.onLeave) spec.onLeave(); });
    if (spec.onClick) {
      svg.style.cursor = "pointer";
      svg.addEventListener("click", (e) => {
        const rect = svg.getBoundingClientRect();
        spec.onClick(xs.invert((e.clientX - rect.left) / rect.width * width));
      });
    }
    svg.addEventListener("blur", hide);
    svg.addEventListener("keydown", (e) => {
      if (!grid.length) return;
      const stepSize = e.shiftKey ? 10 : 1;
      if (e.key === "ArrowRight") show((state.index === null ? -1 : state.index) + stepSize);
      else if (e.key === "ArrowLeft") show((state.index === null ? grid.length : state.index) - stepSize);
      else if (e.key === "Escape") hide();
      else return;
      e.preventDefault();
    });
  }

  draw();
  new ResizeObserver(() => { if (container.clientWidth && container.clientWidth !== container._w) { container._w = container.clientWidth; draw(); } }).observe(container);
  return { redraw: draw, spec };
}

// Horizontal bars. spec = {rows: [...], x: {label, domain, format}, labelsAbove, aria}
// A row is a bar {label, value, color, end, endShort, pending, outline, note} or a group title {header, ref}: the title
// is drawn in bold, and `ref` is a dashed vertical line at that value through the bars of the group.
// `end` is the text at the bar's end (defaults to the formatted value); `endShort` replaces it on a narrow chart.
// `outline`: the bar is drawn as a dashed outline of its colour instead of a filled bar.
function barChart(container, spec) {
  const tip = document.createElement("div");
  tip.className = "tip";

  function draw() {
    container.textContent = "";
    tip.style.display = "none";  // a redraw (new task, new target) never leaves an old tooltip behind
    container.appendChild(tip);
    const width = Math.max(280, container.clientWidth || 600);
    const narrow = width < 520;
    const above = spec.labelsAbove;  // small cards: the name sits on its own line above the bar, never shortened
    const labelWidth = above ? 0 : (narrow ? Math.min(150, width * 0.42) : 300);
    const band = above ? 40 : 30;
    const headBand = 30;
    const m = { top: above ? 14 : 8, right: narrow ? 60 : 80, bottom: 40, left: above ? 2 : labelWidth };
    const height = m.top + m.bottom + spec.rows.reduce((h, r) => h + (r.header ? headBand : band), 0);
    // A group, not an image: every bar is its own focusable image with its name and value for screen readers.
    const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, role: "group", "aria-label": spec.aria || "" }, container);
    const max = spec.x.domain ? spec.x.domain[1] : Math.max(1, ...spec.rows.map((r) => r.value || 0)) * 1.05;
    const xs = scale("linear", [0, max], [m.left, width - m.right]);
    const fmt = spec.x.format || fmtTick;
    for (const v of niceTicks(0, max, narrow ? 3 : 5)) {
      el("line", { class: "gridline", x1: xs(v), x2: xs(v), y1: m.top, y2: height - m.bottom }, svg);
      text(svg, xs(v), height - m.bottom + 16, fmt(v), { "text-anchor": "middle" });
    }
    el("line", { class: "axisline", x1: xs(0), x2: xs(0), y1: m.top, y2: height - m.bottom }, svg);
    text(svg, (m.left + width - m.right) / 2, height - 6, spec.x.label, { "text-anchor": "middle" });
    let top = m.top;
    let groupRef;  // the dashed reference value of the current group, drawn through each of its bars (not the names)
    spec.rows.forEach((r) => {
      if (r.header) {
        text(svg, m.left, top + 20, r.header, { "text-anchor": "start", class: "group-title" });
        groupRef = r.ref;
        top += headBand;
        return;
      }
      const y = top + band / 2 + (above ? 6 : 0);
      top += band;
      const label = above ? text(svg, m.left, y - 13, r.label, { "text-anchor": "start", class: "row-label" })
        : text(svg, m.left - 10, y + 4, r.label, { "text-anchor": "end", class: "row-label" });
      const maxChars = Math.floor((labelWidth - 14) / 6.4);
      if (!above && r.label.length > maxChars) {  // long names are shortened in the chart; the full name is in the tooltip and table
        label.textContent = r.label.slice(0, maxChars - 1) + "…";
        el("title", {}, label).textContent = r.label;
      }
      const g = el("g", { tabindex: "0", role: "img", class: "bar", "aria-label": `${r.label}: ${r.value === null ? (r.pending || "pending") : fmt(r.value)}` }, svg);
      let barEnd = xs(0);
      if (r.value === null || r.value === undefined) {
        text(g, xs(0) + 8, y + 4, r.pending || "pending", { class: "missing" });
      } else {
        const w = Math.max(2, xs(r.value) - xs(0));
        const h = 16;
        barEnd = xs(0) + w;
        if (r.outline) {
          el("rect", { x: xs(0) + 0.75, y: y - h / 2 + 0.75, width: Math.max(0, w - 1.5), height: h - 1.5, rx: 3, fill: "none",
            stroke: r.color, "stroke-width": 1.5, "stroke-dasharray": "5 3" }, g);
        } else {
          // A 4px rounded end, square at the baseline.
          el("path", { d: `M${xs(0)},${y - h / 2} h${Math.max(0, w - 4)} a4,4 0 0 1 4,4 v${h - 8} a4,4 0 0 1 -4,4 h${-Math.max(0, w - 4)} z`, fill: r.color, opacity: r.opacity || 1 }, g);
        }
        if (groupRef !== undefined) el("line", { x1: xs(groupRef), x2: xs(groupRef), y1: y - h / 2 - 3, y2: y + h / 2 + 3, class: "group-ref" }, g);
        // the number at the bar's end; if the group's reference line is just right of the bar, past the line
        const clear = groupRef !== undefined && xs(groupRef) >= barEnd && xs(groupRef) - barEnd < 40 ? xs(groupRef) + 6 : barEnd + 6;
        const endText = text(g, clear, y + 4, (narrow && r.endShort) || (r.end !== undefined ? r.end : fmt(r.value)), { class: "direct" });
        const box = endText.getBBox();
        if (box.x + box.width > width - 2) {  // no room right of the bar: put the number above its end
          endText.setAttribute("x", width - 2); endText.setAttribute("text-anchor", "end"); endText.setAttribute("y", y - 9);
        }
      }
      el("rect", { x: 0, y: y - band / 2 - (above ? 6 : 0), width, height: band, fill: "transparent" }, g);
      const showTip = () => {
        tip.textContent = "";
        const value = document.createElement("strong");
        value.textContent = r.value === null || r.value === undefined ? (r.pending || "pending") : (r.end || fmt(r.value));
        const name = document.createElement("div");
        name.className = "name";
        name.textContent = r.label + (r.note ? " · " + r.note : "");
        tip.append(value, name);
        tip.style.display = "block";
        // right of the bar's end; if there is no room, above the row, so that it never covers the next bar
        const scaleX = container.clientWidth / width, scaleY = container.clientHeight / height;
        const right = (barEnd + 70) * scaleX;
        if (right + tip.offsetWidth <= container.clientWidth) {
          tip.style.left = right + "px";
          tip.style.top = Math.max(0, (y - band / 2) * scaleY) + "px";
        } else {
          tip.style.left = Math.max(0, container.clientWidth - tip.offsetWidth) + "px";
          tip.style.top = Math.max(0, (y - band / 2 - (above ? 14 : 0)) * scaleY - tip.offsetHeight - 2) + "px";
        }
      };
      if (spec.noTip) return;  // everything is already written at the bar's end
      g.addEventListener("pointerenter", showTip);
      g.addEventListener("focus", showTip);
      g.addEventListener("pointerleave", () => { tip.style.display = "none"; });
      g.addEventListener("blur", () => { tip.style.display = "none"; });
    });
  }

  draw();
  new ResizeObserver(() => { if (container.clientWidth && container.clientWidth !== container._w) { container._w = container.clientWidth; draw(); } }).observe(container);
  return { redraw: draw, spec };
}

// Dot chart: one row per item, a dot at its value on a shared axis, vertical reference lines across the rows.
// spec = {rows: [...], x: {label, domain}, vlines: [{x, label, color, groups}], bands: [{x0, x1, color, groups}],
//         selected, onSelect(id), aria}
// A row is an item {id, group, label, value, end, color, ref: {value, color}, missing} or a group title {header, group}.
// Lines and bands with `groups` are drawn only across the rows of those groups. A thin line in the reference's colour
// joins a row's own reference tick to its dot. A row whose value is missing gets an arrow at the right edge with its
// `missing` text. Clicking or pressing Enter on a row calls onSelect.
function dotChart(container, spec) {
  function draw() {
    container.textContent = "";
    const width = Math.max(280, container.clientWidth || 600);
    const narrow = width < 900;  // below 900 px the names stand on their own line above each row
    const labelWidth = narrow ? 0 : 320;
    const subs = spec.rows.some((r) => r.sub);  // a short grey line under each name needs taller rows
    const band = narrow ? (subs ? 66 : 52) : (subs ? 42 : 32);
    const headBand = narrow ? 30 : 28;
    const labelled = (spec.vlines || []).filter((v) => v.label);
    // spec.topExtra: room above the rows for the drawing of spec.annotate
    const m = { top: 14 + 16 * labelled.length + (spec.topExtra || 0), right: narrow ? 16 : 150, bottom: 40, left: narrow ? 8 : labelWidth };
    const rowsHeight = spec.rows.reduce((h, r) => h + (r.header ? headBand : band), 0);
    const height = m.top + m.bottom + rowsHeight;
    const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, role: "group", "aria-label": spec.aria || "" }, container);
    const xs = scale("linear", spec.x.domain, [m.left, width - m.right]);
    // where every row and every group sits
    let top = m.top;
    const span = {};
    const layout = spec.rows.map((r) => {
      const h = r.header ? headBand : band;
      const place = { r, top, h };
      const sp = span[r.group] || (span[r.group] = { top, bottom: top });
      if (!r.header) sp.bottom = top + h;
      else sp.top = top + h;
      top += h;
      return place;
    });
    const extent = (groups) => groups ? [Math.min(...groups.map((g) => span[g].top)), Math.max(...groups.map((g) => span[g].bottom))]
      : [m.top, height - m.bottom];
    for (const v of niceTicks(spec.x.domain[0], spec.x.domain[1], narrow ? 4 : 6)) {
      el("line", { class: "gridline", x1: xs(v), x2: xs(v), y1: m.top, y2: height - m.bottom }, svg);
      text(svg, xs(v), height - m.bottom + 16, fmtTick(v), { "text-anchor": "middle" });
    }
    text(svg, (m.left + width - m.right) / 2, height - 6, spec.x.label, { "text-anchor": "middle" });
    // On a narrow chart the names stand on their own line above each row, so lines and bands are drawn row by row,
    // only across the dots, never through a name. On a wide chart they run through the whole group.
    const inGroup = (item, group) => !item.groups || item.groups.includes(group);
    const rowSpans = (item) => (narrow ? layout.filter((p) => !p.r.header && inGroup(item, p.r.group)).map((p) => {
      const y = p.top + p.h / 2 + 8;
      return [y - 11, y + 11];
    }) : [extent(item.groups)]);
    for (const b of spec.bands || []) {
      for (const [y0, y1] of rowSpans(b)) {
        el("rect", { x: xs(b.x0), y: y0, width: Math.max(1, xs(b.x1) - xs(b.x0)), height: y1 - y0, fill: b.color, opacity: 0.16 }, svg);
      }
    }
    // labels of the vertical lines: above the chart, centred over their own line and in its colour, one per line
    labelled.forEach((line, k) => {
      const t = text(svg, xs(line.x), 12 + 16 * k, line.label, { "text-anchor": "middle", class: "ref-label strong", style: `fill: ${line.textColor || line.color}` });
      const box = t.getBBox();
      if (box.x < 2) t.setAttribute("x", xs(line.x) + (2 - box.x));
      else if (box.x + box.width > width - 2) t.setAttribute("x", xs(line.x) - (box.x + box.width - width + 2));
      el("line", { x1: xs(line.x), x2: xs(line.x), y1: 16 + 16 * k, y2: m.top, stroke: line.color, "stroke-width": 1, "stroke-dasharray": "2 3" }, svg);
    });
    for (const line of spec.vlines || []) {
      for (const [y0, y1] of rowSpans(line)) el("line", { x1: xs(line.x), x2: xs(line.x), y1: y0, y2: y1, stroke: line.color, "stroke-width": 2 }, svg);
    }
    for (const { r, top: rowTop, h } of layout) {
      if (r.header) {
        text(svg, narrow ? m.left : 8, rowTop + h - 9, r.header, { "text-anchor": "start", class: "group-title" });
        el("line", { x1: 0, x2: width, y1: rowTop + 2, y2: rowTop + 2, class: "gridline" }, svg);
        continue;
      }
      const y = rowTop + h / 2 + (narrow ? 8 : 0);
      const g = el("g", { tabindex: "0", role: "button", class: "dot-row" + (r.id === spec.selected ? " selected" : ""),
        "aria-pressed": r.id === spec.selected ? "true" : "false", "aria-label": `${r.label}: ${r.end}` }, svg);
      el("rect", { x: 0, y: rowTop, width, height: h, class: "row-hit" }, g);
      const labelClass = "row-label" + (r.strong ? " strong" : "");  // r.strong: a row the text leans on, in bold
      if (narrow) {  // the name on its own line above the row (lines and bands are drawn below it)
        text(g, m.left, y - (r.sub ? 28 : 14), r.label, { "text-anchor": "start", class: labelClass });
        if (r.sub) text(g, m.left, y - 14, r.sub, { "text-anchor": "start", class: "row-sub" });
      } else {
        text(g, m.left - 12, y + (r.sub ? -3 : 4), r.label, { "text-anchor": "end", class: labelClass });
        if (r.sub) text(g, m.left - 12, y + 12, r.sub, { "text-anchor": "end", class: "row-sub" });
      }
      const hasRef = r.ref && r.ref.value !== null && r.ref.value !== undefined;
      const dotX = r.value === null || r.value === undefined ? width - m.right - 10 : xs(r.value);
      if (hasRef) {
        el("line", { x1: xs(r.ref.value), x2: dotX, y1: y, y2: y, stroke: r.ref.color, "stroke-width": 1.5, opacity: 0.7 }, g);
        if (r.ref.hollow) el("circle", { cx: xs(r.ref.value), cy: y, r: 5.5, fill: "var(--surface)", stroke: r.ref.color, "stroke-width": 2 }, g);
        else el("line", { x1: xs(r.ref.value), x2: xs(r.ref.value), y1: y - 8, y2: y + 8, stroke: r.ref.color, "stroke-width": 3 }, g);
      }
      // the 95% interval of the row as a whisker in the dot's colour; an open upper end runs to the edge
      const hasLo = typeof r.lo === "number";
      if (hasLo) {
        const x0 = xs(r.lo), x1 = typeof r.hi === "number" ? xs(r.hi) : width - m.right - 12;
        el("line", { x1: x0, x2: x1, y1: y, y2: y, stroke: r.color || "var(--ink)", "stroke-width": 2 }, g);
        el("line", { x1: x0, x2: x0, y1: y - 5, y2: y + 5, stroke: r.color || "var(--ink)", "stroke-width": 2 }, g);
        if (typeof r.hi === "number") el("line", { x1: x1, x2: x1, y1: y - 5, y2: y + 5, stroke: r.color || "var(--ink)", "stroke-width": 2 }, g);
        else el("line", { x1: x1, x2: x1 + 6, y1: y, y2: y, stroke: r.color || "var(--ink)", "stroke-width": 2, "stroke-dasharray": "2 2" }, g);
      }
      if (r.value === null || r.value === undefined) {
        const x = width - m.right;
        el("path", { d: `M${x - 10},${y - 6} L${x},${y} L${x - 10},${y + 6} z`, fill: "var(--ink-2)" }, g);
        if (narrow) text(g, x, y + 18, r.missing || "not reached", { "text-anchor": "end", class: "direct" });
        else text(g, x + 6, y + 4, r.missing || "not reached", { "text-anchor": "start", class: "direct" });
      } else {
        el("circle", { cx: dotX, cy: y, r: 6, fill: r.color || "var(--ink)", stroke: "var(--surface)", "stroke-width": 2 }, g);
        // the number right of the dot (past its whisker), unless a reference line of its row or the edge is in the
        // way: then left of it
        const rightX = (typeof r.hi === "number" ? Math.max(dotX, xs(r.hi)) : dotX) + 10;
        const leftX = (hasLo ? Math.min(dotX, xs(r.lo)) : dotX) - 10;
        const endText = text(g, rightX, y + 4, r.end, { "text-anchor": "start", class: "direct" });
        const crossings = (bx) => (spec.vlines || []).filter((v) => inGroup(v, r.group) && xs(v.x) > bx.x - 3 && xs(v.x) < bx.x + bx.width + 3).length
          + (hasRef && xs(r.ref.value) > bx.x - 3 && xs(r.ref.value) < bx.x + bx.width + 3 ? 1 : 0);
        const right = endText.getBBox();
        const rightBad = crossings(right) + (right.x + right.width > width - 2 ? 2 : 0);
        if (rightBad) {
          endText.setAttribute("x", leftX); endText.setAttribute("text-anchor", "end");
          const left = endText.getBBox();
          if (crossings(left) + (left.x < 2 ? 2 : 0) > rightBad) { endText.setAttribute("x", rightX); endText.setAttribute("text-anchor", "start"); }
        }
      }
      const choose = () => { if (spec.onSelect) spec.onSelect(r.id); };
      g.addEventListener("click", choose);
      // spec.onHover(id) / spec.onHover(null): a row under the pointer, without a redraw of this chart
      if (spec.onHover) {
        g.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") spec.onHover(r.id); });
        g.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") spec.onHover(null); });
      }
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(); } });
    }
    // spec.annotate(svg, xs, box): extra drawing; box.rows gives the middle height of every row by its id
    if (spec.annotate) {
      const rowY = Object.fromEntries(layout.filter((p) => !p.r.header).map((p) => [p.r.id, p.top + p.h / 2 + (narrow ? 8 : 0)]));
      spec.annotate(svg, xs, { top: m.top, bottom: height - m.bottom, left: m.left, right: width - m.right, width, narrow, rows: rowY });
    }
  }
  draw();
  new ResizeObserver(() => { if (container.clientWidth && container.clientWidth !== container._w) { container._w = container.clientWidth; draw(); } }).observe(container);
  return { redraw: draw, spec };
}
