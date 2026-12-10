// Fills the post from window.BLOG_DATA (data/bundle.js): numbers in the text, tables, pictures and the figures the
// reader plays with. No result is written here; a value that is missing shows as "pending".
"use strict";

const DATA = window.BLOG_DATA || {};
const derived = {};
DATA.derived = derived;

// "results.tasks.cifar10.main"; "part.<id>.steps.1" looks a control of Figure 8 up by its id.
function get(path) {
  let v = DATA;
  let parts = path.split(".");
  if (parts[0] === "part") {
    v = (get("controls.parts") || []).find((p) => p.id === parts[1]);
    parts = parts.slice(2);
  }
  for (const part of parts) {
    if (v === null || v === undefined) return undefined;
    v = v[part];
  }
  return v;
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const int = (v) => Math.round(v).toLocaleString("en-US");

const FORMATS = {
  int,
  pct0: (v) => `${Math.round(v)}%`,
  pct1: (v) => `${v.toFixed(1)}%`,
  pctfrac: (v) => `${Math.round(100 * v)}%`,
  x1: (v) => `${v.toFixed(1)}×`,
  x2: (v) => `${v.toFixed(2)}×`,
  ms: (v) => `${v.toFixed(1)} ms`,  // one decimal, so that the ratios and seconds in the text follow from what is shown
  s0: (v) => `${v.toFixed(0)} s`,
  f0: (v) => v.toFixed(0), f1: (v) => v.toFixed(1), f2: (v) => v.toFixed(2), f3: (v) => v.toFixed(3),
  text: (v) => String(v),
  word: (v) => ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][v] || int(v),
  // two-number ranges: [low, high]
  range2: (v) => `${v[0].toFixed(2)}–${v[1].toFixed(2)}`,
  intrange: (v) => `${int(v[0])}–${int(v[1])}`,
  xrange: (v) => `${v[0].toFixed(1)}–${v[1].toFixed(1)}×`,
};

function format(value, kind) {
  if (value === null || value === undefined) return null;
  if (kind === "text") return FORMATS.text(value);
  if (Array.isArray(value)) return value.length === 2 && value.every(isNum) ? FORMATS[kind](value) : null;
  return isNum(value) ? FORMATS[kind || "int"](value) : null;
}

const pendingChip = () => make("span", "pending", "pending");

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// ---------------------------------------------------------------- numbers that combine data files

function derive() {
  const tasks = get("results.tasks") || {};
  // The range of "fewer steps" of the 300M denoiser with Adam over every target of the three tasks of Figure 5, on both
  // sets of runs (the reporting runs and the fresh runs).
  const fresh = get("results.fresh") || {};
  const ratios = (names, method = "ours_300_adam") => names.flatMap((t) => [tasks[t], fresh[t]].filter(Boolean)
    .flatMap((d) => Object.values(d.rows[method].against_bar.test).map((c) => c.ratio))).filter(isNum);
  const range = (values) => (values.length ? [Math.min(...values), Math.max(...values)] : null);
  derived.ratio_range = range(ratios(["cifar10", "heldout", "svhn"]));
  if (derived.ratio_range) derived.ratio_min = Math.floor(10 * derived.ratio_range[0]) / 10;  // "at least", so rounded down
  derived.ratio_range_plain = range(ratios(["cifar10", "heldout", "svhn"], "ours_300_plain"));
  // Paired runs over every task at its main target: the three tasks of Figure 1 (held-out classes: fresh runs) and the
  // new datasets of Figure 6. A pair shares the initialization and the mini-batches.
  const main = [["tasks", "cifar10"], ["fresh", "heldout"], ["tasks", "svhn"]].map(([set, t]) => get(`results.${set}.${t}`))
    .concat(Object.values(get("results.other") || {})).filter(Boolean);
  const pair = (d) => d.rows.ours_300_adam.against_bar.test[String(d.main)];
  derived.pairs_first = main.reduce((n, d) => n + pair(d).first_in, 0);
  derived.pairs_total = main.reduce((n, d) => n + pair(d).runs, 0);
  derived.other_count = Object.keys(get("results.other") || {}).length;
  derived.task_count = 3 + derived.other_count;
  derived.untuned_count = 1 + derived.other_count;  // SVHN and the new datasets: no setting of our method chosen on them
  const weights = get("controls.network.weights");
  derived.gpt2_times = get("controls.did_not_work.gpt2.weights") / weights;
  derived.vit_times = get("controls.did_not_work.vit.weights") / weights;
  // Figure 4: the best noise level against no denoiser and against tuned latent Adam on the same exploration runs
  const levels = get("controls.levels");
  if (levels) {
    const best = Math.min(...levels.rows.filter((r) => r.level > 0).map((r) => r.steps[1]));
    derived.level_vs_none = levels.rows.find((r) => r.level === 0).steps[1] / best;
    derived.level_vs_bar = levels.baseline_test / best;
  }
  // The cost: GPU-hours of the zoo of the 300M model (networks / networks per H100-hour), and the time to 66% on CIFAR-10
  // for one network (median steps × time per step of one network)
  const cost = get("controls.cost");
  if (cost) {
    const z = cost.training;
    derived.zoo_gpu_hours = [z.zoo_files.networks / z.zoo_networks_per_gpu_hour_range[1], z.zoo_files.networks / z.zoo_networks_per_gpu_hour_range[0]];
    const cifar = (id) => get(`results.tasks.cifar10.rows.${id}.steps.test.66.median`);
    derived.seconds_ours = cifar("ours_300_adam") * cost.ms_300[0] / 1000;
    derived.seconds_bar = cifar("bar") * cost.ms_latent[0] / 1000;
  }
  // Held-out classes: where the mean accuracy through the 300M denoiser peaks, and how much it loses to the end.
  const heldout = (get("results.tasks.heldout.series") || []).find((s) => s.id === "ours_300_adam");
  if (heldout) {
    const i = heldout.mean.indexOf(Math.max(...heldout.mean));
    const last = heldout.mean.length - 1;
    derived.heldout_peak = { step: heldout.steps[i], accuracy: heldout.mean[i], drop_mean: heldout.mean[i] - heldout.mean[last] };
  }
}

// ---------------------------------------------------------------- text

function fillNumbers(root) {
  for (const node of root.querySelectorAll("x-n")) {
    const text = format(get(node.getAttribute("k")), node.getAttribute("f"));
    node.textContent = "";
    if (text === null) node.appendChild(pendingChip());
    else {
      node.className = "v";
      node.textContent = text;
    }
  }
}

function header() {
  const name = get("meta.name");
  if (name) document.title = name;
  const code = get("meta.links.code");
  document.getElementById("status-line").hidden = Boolean(code);
  // Links without an address are not shown at all; the footer says that code and weights are not public yet.
  const links = document.getElementById("header-links");
  for (const [label, url] of [["Code", code], ["Models", get("meta.links.models")]]) {
    if (!url) continue;
    const a = make("a", null, label);
    a.href = url;
    links.append(" · ", a);
  }
  links.append(" · ");
  const cite = make("a", null, "Cite");
  cite.href = "#citation";
  links.append(cite);
  const year = (get("meta.updated") || "").slice(0, 4);
  const author = get("meta.authors");  // one author, "First Last"; BibTeX wants "Last, First"
  const last = author.split(" ").slice(-1)[0], first = author.split(" ").slice(0, -1).join(" ");
  const canonical = document.querySelector('link[rel="canonical"]');  // the address of the post, where the page states it
  document.getElementById("bibtex").textContent =
    `@misc{${last.toLowerCase()}${year}${name.split(" ")[0].toLowerCase().replace(/[^a-z]+/g, "")},\n` +
    `  title  = {${name}},\n` +
    `  author = {${last}, ${first}},\n` +
    `  year   = {${year}}` + (canonical ? `,\n  howpublished = {\\url{${canonical.href}}}` : "") +
    (code ? `,\n  note   = {${code}}` : "") + "\n}";
}

function themeToggle() {
  const button = document.getElementById("theme-toggle");
  if (!button) return;  // a host page with one theme of its own has no switch
  const current = () => document.documentElement.dataset.theme
    || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const label = () => { button.textContent = current() === "dark" ? "Light theme" : "Dark theme"; };
  button.addEventListener("click", () => {
    const next = current() === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch (e) {}
    label();
  });
  label();
}

// Margin notes. On a wide screen they float in the right margin next to the start of their paragraph; below 1240 px
// a copy is shown after the paragraph instead, so that a note never cuts a sentence in two.
function sideNotes() {
  for (const note of document.querySelectorAll("main p > .side")) {
    const copy = make("aside", "side-after");
    copy.innerHTML = note.innerHTML;
    note.parentElement.after(copy);
  }
}

// On a wide screen the contents also sit in the left margin, once the reader has scrolled past Figure 1.
function sideContents() {
  const nav = document.getElementById("side-contents");
  nav.appendChild(make("p", "side-title", "Contents"));
  nav.appendChild(document.querySelector("#contents ol").cloneNode(true));
  new IntersectionObserver(([entry]) => {
    nav.classList.toggle("on", !entry.isIntersecting && entry.boundingClientRect.top < 0);
  }).observe(document.getElementById("figure-race"));
  // the section being read is marked: the last section heading above the upper third of the window
  const links = [...nav.querySelectorAll("a")];
  const heads = links.map((a) => document.getElementById(a.getAttribute("href").slice(1)));
  const mark = () => {
    let current = -1;
    heads.forEach((h, i) => { if (h && h.getBoundingClientRect().top < window.innerHeight / 3) current = i; });
    links.forEach((a, i) => a.classList.toggle("current", i === current));
  };
  window.addEventListener("scroll", mark, { passive: true });
  mark();
}

function populationTable() {
  const models = get("population.models");
  const container = document.getElementById("table-population");
  if (!models) { container.replaceWith(pendingChip()); return; }
  const wrap = document.createElement("div");
  const f2 = (v) => (v + 1e-9).toFixed(2);  // 2.295 is written 2.30, as on paper (binary floats would give 2.29)
  fillTable(wrap, ["Model (Hugging Face)", "Weights", "Loss, original", "Reconstructed", "Uniform guess"],
    models.map((m) => [m.model.split("/").pop(), int(m.parameters), f2(m.loss_original), f2(m.loss_reconstructed), f2(m.loss_chance)]));
  container.replaceWith(wrap.firstChild);
  const refined = models.map((m) => f2(m.loss_refined)).join(", ");
  const cosine = Math.max(...models.map((m) => m.gradient_cosine_reconstructed));
  document.getElementById("population-note").append(` After 10 steps of refining the latents the losses are ${refined}. ` +
    `The cosine between the task gradient at the reconstructed and at the original weights is about ${cosine.toFixed(2)} or less.`);
}

// ---------------------------------------------------------------- figures

// One colour per method on the whole page; a dashed line is the same model with the fixed-length step.
const C = { ours: "var(--s1)", bar: "var(--s2)", m30: "var(--s3)", planA: "var(--s7)", other: "var(--muted)", plain: "var(--ink-2)" };  // plain: plain gradient descent of the toy; orange always means tuned latent Adam
// darker shades of the same colours for text, so that coloured words keep a contrast of at least 4.5 : 1
const TEXT = { ours: "var(--s1-text)", bar: "var(--s2-text)", m30: "var(--s3-text)", plain: "var(--ink-2)" };
const STYLE = {
  ours_300_adam: { color: C.ours, text: TEXT.ours }, ours_300_plain: { color: C.ours, text: TEXT.ours, dash: true },
  bar: { color: C.bar, text: TEXT.bar }, bar_plain: { color: C.bar, text: TEXT.bar, dash: true },
  ours_30_adam: { color: C.m30, text: TEXT.m30 }, ours_30_plain: { color: C.m30, text: TEXT.m30, dash: true },
};
const ORDER = ["ours_300_adam", "ours_300_plain", "ours_30_adam", "ours_30_plain", "bar", "bar_plain"];
const label = (id) => (get(`results.methods.${id}`) || { label: id }).label;
const short = (id) => (get(`results.methods.${id}`) || { short: id }).short;
const TASKS = ["cifar10", "heldout", "svhn"];
const TASK_BUTTON = { cifar10: "CIFAR-10", heldout: "Held-out classes", svhn: "SVHN" };
const TASK_NAME = { cifar10: "CIFAR-10", heldout: "the 32 tasks from held-out classes", svhn: "SVHN" };

// "905" or "655 (22 of 32 runs)" or "not reached (4 of 16)".
function stepsText(cell) {
  if (!cell) return null;
  const share = cell.reached < cell.runs ? ` (${cell.reached} of ${cell.runs} runs)` : "";
  return isNum(cell.median) ? int(cell.median) + share : `not reached${share}`;
}

// The same for a readout panel: ["655", "22 of 32 runs"].
function stepsPair(cell) {
  return [isNum(cell.median) ? int(cell.median) : "not reached", cell.reached < cell.runs ? `${cell.reached} of ${cell.runs} runs` : null];
}

// A readout panel: a bold title and labelled values, rebuilt on every change. rows: [[name, value, style or null]];
// a value may be [main, remark]: the remark goes on its own line under the main value.
function readout(container, title, rows, footnote) {
  container.textContent = "";
  if (title) container.appendChild(make("div", "readout-title", title));
  for (const [name, value, style] of rows) {
    const row = make("div", "readout-row");
    const left = make("span", "name");
    if (style) left.appendChild(lineKey(style));
    left.append(name);
    const [main, remark] = Array.isArray(value) ? value : [value, null];
    const right = make("span", "value");
    right.appendChild(make("strong", null, main === null || main === undefined ? "pending" : main));
    if (remark) right.appendChild(make("span", "remark", remark));
    row.append(left, right);
    container.appendChild(row);
  }
  if (footnote) container.appendChild(make("p", "readout-note", footnote));
}

function lineKey(style) {
  const key = make("span", "key");
  key.style.borderTopColor = style.color;
  if (style.dash || style.dashArray) key.style.borderTopStyle = style.dashArray === "2 3" ? "dotted" : "dashed";
  return key;
}

// A tile of an image sheet (img/*.png, `columns` × `rows` tiles of `tile` pixels) as a canvas that scales with CSS.
// Every sheet is loaded once; tiles are copied from it when it arrives.
const SHEETS = {};
function tile(sheet, index, title) {
  const canvas = make("canvas", "tile");
  canvas.width = canvas.height = sheet.tile;
  if (!SHEETS[sheet.file]) {
    const image = new Image();
    SHEETS[sheet.file] = { image, waiting: [] };
    image.onload = () => { for (const draw of SHEETS[sheet.file].waiting) draw(); SHEETS[sheet.file].waiting = null; };
    image.src = (window.BLOG_ASSETS || "") + sheet.file;  // a host page keeps the pictures in a folder of its own
  }
  const entry = SHEETS[sheet.file];
  const [col, row] = [index % sheet.columns, Math.floor(index / sheet.columns)];
  const draw = () => canvas.getContext("2d").drawImage(entry.image, col * sheet.tile, row * sheet.tile, sheet.tile, sheet.tile, 0, 0, sheet.tile, sheet.tile);
  if (entry.waiting) entry.waiting.push(draw); else draw();
  if (title) { canvas.title = title; canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", title); }
  return canvas;
}

const SHORT_CLASS = { airplane: "plane", automobile: "car" };

// Figure 1: the race. Single runs and their median over the whole run, the median steps to the target and the
// ratio above the curves, a marker at the chosen step, and the answers of both methods on 30 real test images.
// The held-out classes are drawn from the fresh runs, whose targets were written down before they ran.
const RACE_SET = { cifar10: "tasks", heldout: "fresh", svhn: "tasks" };
const RACE_LINE = { cifar10: "CIFAR-10, 50 runs", heldout: "Tasks from the 20 held-out CIFAR-100 classes, 32 fresh runs",
  svhn: "SVHN, house numbers, 32 runs" };
function figureRace() {
  let task = "cifar10";
  const dataOf = (t) => get(`results.${RACE_SET[t]}.${t}`);
  const end = get("results.steps_run");
  const pics = get("pictures");
  const preview = document.body.classList.contains("preview");
  const withPictures = Boolean(pics && pics.race && !preview);
  const count = withPictures ? pics.race.labels.length : 0;  // 30: the first three test images of every class
  // The marker starts at the step where the two methods differ most on these pictures (ties: the larger difference
  // on all 10,000 test images), so that the pictures show the race before anyone presses play.
  const startStep = () => {
    if (!withPictures) return end;
    const right = (id, k) => pics.race[id].modal_label[k].filter((c, i) => c === pics.race.labels[i]).length;
    const all = (id, k) => pics.race[id].accuracy_all_test_images[k];
    let best = 0;
    pics.steps.forEach((_, k) => {
      const [d, b] = [right("ours_300_adam", k) - right("bar", k), right("ours_300_adam", best) - right("bar", best)];
      if (d > b || (d === b && all("ours_300_adam", k) - all("bar", k) > all("ours_300_adam", best) - all("bar", best))) best = k;
    });
    return pics.steps[best];
  };
  const firstStep = preview ? end : startStep();
  let step = firstStep;
  let playing = null;
  const extra = new Set();
  const slider = document.getElementById("race-step");
  const play = document.getElementById("race-play");
  const plotBox = document.getElementById("race-plot");
  const marker = {};  // the dashed line at the chosen step and a dot on each median; moved without a redraw
  // two columns from 1,000 px: the chart as tall as the grid of pictures beside it
  const tall = !preview && window.matchMedia("(min-width: 1000px) and (min-height: 860px)").matches;
  const spec = { series: [], aria: "Test accuracy against the number of mini-batch gradients", height: preview ? 222 : tall ? 470 : 290,
    narrowHeight: 220, right: 92, narrowRight: 92, tipBottom: true, tipTopLeft: true,
    x: { type: "linear", domain: [0, end], label: "mini-batch gradients (steps)", tipLabel: "step", snap: 10 },
    y: { domain: [0, 80], label: "test accuracy, %", format: (v) => (Number.isInteger(v) ? `${v}` : v.toFixed(1)) },
    // hovering the chart moves the marker, the step shown and the pictures, as the slider does; leaving it returns to
    // the slider's step
    onHover: (x) => { if (!playing) show(x); },
    onLeave: () => { if (!playing) show(step); } };
  const chart = lineChart(plotBox, spec);

  // The baseline row drawn: on the fresh runs the protocol counts the better of two averagings at every target.
  const barOf = (data) => (data.bar_choice ? data.bar_choice.test[String(data.main)] : "bar");

  // The bold first sentence of the caption and the line above the chart follow the chosen task.
  const caption = () => {
    const data = dataOf(task);
    const target = data.main;
    const versus = data.rows.ours_300_adam.against_bar.test[String(target)];
    const line = document.getElementById("race-task-line");
    line.textContent = `${RACE_LINE[task]}; target ${target}% test accuracy. `;
    const rival = make("span", "race-rival", "Orange: tuned latent Adam, that is Adam on Theta's latent codes, tuned for this task.");
    line.appendChild(rival);
    const first = versus.first_in === versus.runs ? `every one of the ${versus.runs} pairs of runs` : `${versus.first_in} of ${versus.runs} pairs of runs`;
    document.getElementById("race-lead").textContent = `Through the denoiser the CNN reaches ${target}% in ${versus.ratio.toFixed(1)}× fewer steps, ` +
      `and gets there first in ${first}.`;
    document.getElementById("race-hint").textContent = task === "cifar10" ? "Hover the chart or press Play: the pictures follow the step."
      : "Hover the chart for the values; on the right, one picture per class of the task.";
  };

  const draw = () => {
    const data = dataOf(task);
    const target = data.main;
    const barId = barOf(data);
    const full = Object.fromEntries(data.series.map((s) => [s.id, s]));
    const top = Math.max(...[barId, "ours_300_adam"].map((id) => Math.max(...full[id].median)));
    spec.y.domain = [0, Math.ceil((top + 8) / 10) * 10];  // room above the highest median for the ratio
    const narrow = plotBox.clientWidth < 520;
    const on = withPictures && task === "cifar10";
    spec.x.grid = on ? pics.steps : null;  // the crosshair stops only at steps with pictures, so that all agree
    for (const node of [slider, play, document.getElementById("race-step-value")]) node.hidden = !on && withPictures;
    spec.lines = [{ y: target, label: narrow ? `${target}%` : `target ${target}%`, labelX: end * 0.02, labelAnchor: "start", labelBelow: narrow }];
    const runs = data.run_curves;
    const curve = (id, visible) => ({ id, label: `${short(id)} (median)`, ...STYLE[id === barId ? "bar" : id], kind: "curve", visible,
      width: id === barId || id === "ours_300_adam" ? 2.5 : 2, x: full[id].steps, y: full[id].median });
    spec.series = [
      ...[[barId, "bar"], ["ours_300_adam", "ours_300_adam"]].map(([id, style]) => ({ id: `${id}-runs`, kind: "runs", visible: true,
        color: STYLE[style].color, x: runs.steps, runs: runs[id], opacity: preview ? 0.22 : 0.14 })),
      ...ORDER.filter((id) => id !== "ours_300_adam" && id !== "bar" && full[id]).map((id) => curve(id, extra.has(id))),
      curve(barId, true),
      curve("ours_300_adam", true),
    ];
    const cell = (id) => data.rows[id].steps.test[String(target)];
    spec.marks = ["ours_300_adam", "bar"].map((id) => ({ x: isNum(cell(id).median) ? cell(id).median : null, color: STYLE[id].color,
      label: isNum(cell(id).median) ? int(cell(id).median) : "" }));
    const ratio = data.rows.ours_300_adam.against_bar.test[String(target)];
    spec.annotate = (svg, xs, ys, box) => {
      const y = ys(target);
      // every run's own first crossing as a dot on the target line
      for (const [id, style] of [[barId, "bar"], ["ours_300_adam", "ours_300_adam"]]) {
        for (const s of data.rows[id].run_steps) if (isNum(s)) el("circle", { cx: xs(s), cy: y, r: 2.6, fill: STYLE[style].color, opacity: 0.55 }, svg);
      }
      // the names of the two medians in the right margin, at the height where each ends, pushed apart if close
      const ends = [["ours_300_adam", "ours_300_adam"], [barId, "bar"]].map(([id, style]) => ({ style, y: ys(full[id].median[full[id].median.length - 1]) }));
      ends.sort((p, q) => p.y - q.y);
      if (ends[1].y - ends[0].y < 30) { const mid = (ends[0].y + ends[1].y) / 2; ends[0].y = mid - 15; ends[1].y = mid + 15; }
      for (const e of ends) {
        const words = e.style === "bar" ? ["tuned latent", "Adam"] : (box.narrow ? ["through", "denoiser"] : ["through the", "denoiser"]);
        words.forEach((w, k) => text(svg, box.right + 6, e.y - 3 + 13 * k, w, { "text-anchor": "start", class: "direct-label", style: `fill: ${STYLE[e.style].text}` }));
      }
      // the marker of the chosen step: a vertical line and a dot on each median
      if (!preview) {
        marker.line = el("line", { y1: box.top, y2: box.bottom, stroke: "var(--ink-3)", "stroke-width": 1, "stroke-dasharray": "3 3" }, svg);
        marker.dots = [[barId, "bar"], ["ours_300_adam", "ours_300_adam"]].map(([id, style]) => ({ id,
          node: el("circle", { r: 4.5, fill: STYLE[style].color, stroke: "var(--surface)", "stroke-width": 1.5 }, svg) }));
        Object.assign(marker, { xs, ys, full });
        placeMarker();  // the chart also redraws itself on a resize, so the marker is placed when it is made
      }
      if (!isNum(cell("ours_300_adam").median) || !isNum(cell("bar").median)) return;
      // the ratio above all curves, joined to the two ticks it measures by thin vertical strokes; no backing, so
      // that it cuts no line
      const [a, b] = [xs(cell("ours_300_adam").median), xs(cell("bar").median)];
      // the bracket stays above both medians between the two ticks
      const highest = Math.min(...[barId, "ours_300_adam"].flatMap((id) => full[id].steps.map((x, k) => (x >= cell("ours_300_adam").median - 10 && x <= cell("bar").median + 10 ? ys(full[id].median[k]) : Infinity))));
      const yt = Math.max(box.top + 2, Math.min(box.top + 16, highest - 10));
      el("line", { x1: a, x2: a, y1: yt + 4, y2: y - 13, class: "ratio-tick" }, svg);
      el("line", { x1: b, x2: b, y1: yt + 4, y2: y - 13, class: "ratio-tick" }, svg);
      el("line", { x1: a, x2: b, y1: yt + 4, y2: yt + 4, class: "ratio-tick" }, svg);
      const t = text(svg, (a + b) / 2, yt, `${ratio.ratio.toFixed(1)}× fewer steps`, { "text-anchor": "middle", class: "ratio-text" });
      const r = t.getBBox();
      if (r.x < box.left + 4) t.setAttribute("x", (a + b) / 2 + box.left + 4 - r.x);
      if (r.x + r.width > box.right - 4) t.setAttribute("x", (a + b) / 2 - (r.x + r.width - box.right + 4));
    };
    chart.redraw();
    slider.value = step;
    show(step);
  };

  // Moves the marker, the step shown next to the slider and the pictures to step s (the slider, a hover, or play).
  // On CIFAR-10 the step is the last one with pictures at or before s, so that the three always name the same step.
  function show(s) {
    if (withPictures && task === "cifar10") s = pics.steps.filter((x) => x <= s).pop();
    marker.step = s;
    slider.value = s;  // the slider follows a hover too, so that it, the number and the pictures agree
    document.getElementById("race-step-value").textContent = `step ${int(s)}`;
    placeMarker();
    pictures(s);
  }
  function placeMarker() {
    if (!marker.line || marker.step === undefined) return;
    const s = marker.step;
    marker.line.setAttribute("x1", marker.xs(s));
    marker.line.setAttribute("x2", marker.xs(s));
    for (const d of marker.dots) {
      const f = marker.full[d.id];
      const k = f.steps.findIndex((x) => x >= s);
      d.node.setAttribute("cx", marker.xs(f.steps[k]));
      d.node.setAttribute("cy", marker.ys(f.median[k]));
    }
  }

  // The pictures: 30 CIFAR-10 test images, the first three of every class. Under each image the most common answer of
  // each method over its runs, blue for the runs through the denoiser and orange for tuned latent Adam, with a tick
  // when it is right and in grey when it is wrong. Above them, how many of the 30 each method gets right at this step.
  const box = document.getElementById("race-pictures");
  const tiles = [];
  let score, grid, other, otherNote, rule, allButton, picTip;
  const allLabel = () => (task === "heldout" ? ["Show all 20 classes", "Show 10 classes"] : ["Show all 30 pictures", "Show 10 pictures"]);
  if (withPictures) {
    score = make("div", "pic-score");
    rule = make("p", "pic-rule", "The first three test pictures of every class. Under each: the most common answer of the runs through the denoiser (blue) and of tuned latent Adam (orange); grey when it is wrong.");
    grid = make("div", "pic-grid30");
    picTip = make("div", "pic-tip");
    picTip.hidden = true;
    for (let i = 0; i < count; i++) {
      const cellDiv = make("div", "pic-cell" + (i >= 10 ? " extra" : ""));
      cellDiv.appendChild(tile(pics.race.sprite, i));
      const words = { ours_300_adam: make("div", "pic-said"), bar: make("div", "pic-said") };
      cellDiv.append(words.ours_300_adam, words.bar);
      const t = { i, cellDiv, words };
      // own tooltip: at once on hover, and on a tap on a phone
      cellDiv.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") showTip(t); });
      cellDiv.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") picTip.hidden = true; });
      cellDiv.addEventListener("click", () => { if (picTip.hidden || picTip._for !== t) showTip(t); else picTip.hidden = true; });
      grid.appendChild(cellDiv);
      tiles.push(t);
    }
    allButton = make("button", "pic-all", "Show all 30 pictures");
    allButton.type = "button";
    allButton.addEventListener("click", () => {
      box.classList.toggle("all");
      allButton.textContent = allLabel()[box.classList.contains("all") ? 1 : 0];
    });
    other = make("div", "pic-other");
    otherNote = make("p", "pic-rule");
    box.append(score, grid, picTip, rule, allButton, otherNote, other);
  }
  const shortName = (c) => SHORT_CLASS[pics.class_names[c]] || pics.class_names[c];
  function showTip(t) {
    const k = pics.steps.indexOf(marker.step);
    if (k < 0) return;
    picTip.textContent = "";
    picTip.appendChild(make("div", "pic-tip-head", `${pics.class_names[pics.race.labels[t.i]]}, step ${int(pics.steps[k])}`));
    for (const [id, name] of [["ours_300_adam", "Through the denoiser"], ["bar", "Tuned latent Adam"]]) {
      const share = pics.race[id].share_correct[k][t.i];
      const row = make("div", null, `${name}: most runs say “${pics.class_names[pics.race[id].modal_label[k][t.i]]}”; ` +
        `${Math.round(100 * share)}% of runs are right`);
      row.style.color = STYLE[id].text;
      picTip.appendChild(row);
    }
    picTip._for = t;
    picTip.hidden = false;
    // under the picture, kept inside the box
    const cell = t.cellDiv.getBoundingClientRect(), outer = box.getBoundingClientRect();
    picTip.style.top = `${cell.bottom - outer.top + 4}px`;
    picTip.style.left = `${Math.max(0, Math.min(outer.width - picTip.offsetWidth, cell.left - outer.left))}px`;
  }
  // other tasks: what their images look like
  const showOther = () => {
    other.textContent = "";
    const t = pics.tasks;
    if (task === "svhn") {
      otherNote.textContent = "SVHN: house numbers cut from street photos, one image per digit.";
      for (let d = 0; d < 10; d++) {
        const cellDiv = make("div", "pic-cell");
        cellDiv.append(tile(t.svhn_sprite, d, `digit ${d}`), make("div", "pic-word", `digit ${d}`));
        other.appendChild(cellDiv);
      }
    } else {
      otherNote.textContent = "The twenty held-out CIFAR-100 classes the tasks are built from, one training photo each; each task " +
        "joins them into ten labels (classes showing people are named, not shown).";
      for (let c = 80; c < 100; c++) {
        const cellDiv = make("div", "pic-cell" + (c >= 90 ? " extra" : ""));
        const name = t.cifar100_names[c].replace(/_/g, " ");
        const picture = ["baby", "boy", "girl", "man", "woman"].includes(name) ? make("div", "tile placeholder-tile", name) : tile(t.cifar100_sprite, 2 * c, name);
        cellDiv.append(picture, make("div", "pic-word", name));
        other.appendChild(cellDiv);
      }
    }
  };
  function pictures(s) {
    if (!tiles.length) return;
    const on = task === "cifar10";
    for (const node of [score, grid, rule]) node.style.display = on ? "" : "none";
    for (const node of [other, otherNote]) node.style.display = on ? "none" : "";
    allButton.style.display = task === "svhn" ? "none" : "";
    allButton.textContent = allLabel()[box.classList.contains("all") ? 1 : 0];
    if (!on) picTip.hidden = true;
    // on two columns the other tasks keep the height of the CIFAR-10 pictures, so that the page does not jump when
    // the task changes; on one column they take only their own height
    if (!on) {
      if (other.dataset.task !== task) { showOther(); other.dataset.task = task; }
      box.style.minHeight = "";
      return;
    }
    box.style.minHeight = "";
    let k = 0;
    pics.steps.forEach((x, i) => { if (x <= s) k = i; });
    const right = { ours_300_adam: 0, bar: 0 };
    for (const t of tiles) {
      for (const id of ["ours_300_adam", "bar"]) {
        const ok = pics.race[id].modal_label[k][t.i] === pics.race.labels[t.i];  // the most common answer of the runs is the right one
        if (ok) right[id]++;
        t.words[id].textContent = shortName(pics.race[id].modal_label[k][t.i]) + (ok ? " ✓" : "");
        t.words[id].style.color = ok ? STYLE[id].text : "var(--ink-3)";
      }
    }
    if (!picTip.hidden) showTip(picTip._for);
    score.textContent = "";
    const where = pics.steps[k] === firstStep ? `Step ${int(pics.steps[k])}, where the two differ most on these ${count} pictures` : `Step ${int(pics.steps[k])}`;
    score.appendChild(make("div", "pic-score-head", `${where}: the most common answer is right for`));
    for (const [id, name] of [["ours_300_adam", "through the denoiser"], ["bar", "tuned latent Adam"]]) {
      const line = make("div", "pic-score-line");
      line.style.color = STYLE[id].text;
      line.append(make("strong", null, `${right[id]} of ${count}`), ` ${name}`);
      score.appendChild(line);
    }
    box._cifarHeight = box.offsetHeight;
  }

  // Play: about ten seconds over the whole run, slower over the first 300 steps where the pictures change fastest,
  // with half a second at each median step on the target line.
  const stop = () => {
    if (playing) cancelAnimationFrame(playing);
    playing = null;
    play.textContent = step >= end ? "▶ Play from step 0" : "▶ Play";
  };
  play.addEventListener("click", () => {
    if (playing) { stop(); return; }
    if (step >= end) step = 0;
    play.textContent = "❚❚ Pause";
    const data = dataOf(task);
    const holds = ["ours_300_adam", "bar"].map((id) => data.rows[id].steps.test[String(data.main)].median).filter(isNum);
    let last = null, wait = 0;
    const frame = (now) => {
      if (last !== null) {
        const dt = now - last;
        if (wait > 0) wait -= dt;
        else {
          const next = Math.min(end, step + Math.max(10, Math.round(dt * (step < 300 ? 0.075 : 0.45) / 10) * 10));
          if (holds.some((h) => step < h && next >= h)) { step = holds.find((h) => step < h && next >= h); wait = 500; } else step = next;
          draw();
        }
      }
      last = now;
      if (step >= end && wait <= 0) stop();
      else playing = requestAnimationFrame(frame);
    };
    playing = requestAnimationFrame(frame);
  });
  slider.max = end;
  slider.addEventListener("input", () => { stop(); step = Number(slider.value); draw(); stop(); });
  choices(document.getElementById("race-task"), TASKS.map((id) => [id, TASK_BUTTON[id]]), task,
    (t) => { stop(); task = t; draw(); caption(); stop(); });

  // The other variants sit behind one button; their buttons carry the line keys, so they are also the legend.
  const also = document.getElementById("race-also");
  const more = make("button", "more", "More lines +");
  more.type = "button";
  more.id = "race-more";
  more.setAttribute("aria-expanded", "false");
  const list = make("span", "more-list");
  list.hidden = true;
  more.addEventListener("click", () => {
    list.hidden = !list.hidden;
    more.setAttribute("aria-expanded", String(!list.hidden));
    more.textContent = list.hidden ? "More lines +" : "Fewer lines −";
  });
  const lineButtons = {};
  const SHORT_LINE = { ours_300_plain: "300M, fixed-length step", ours_30_adam: "30M", ours_30_plain: "30M, fixed-length step",
    bar_plain: "Latent Adam, no averaging" };
  for (const id of Object.keys(SHORT_LINE)) {
    const b = make("button");
    b.type = "button";
    b.title = label(id);
    b.setAttribute("aria-pressed", "false");
    b.append(lineKey(STYLE[id]), SHORT_LINE[id]);
    b.addEventListener("click", () => {
      if (extra.has(id)) extra.delete(id); else extra.add(id);
      b.setAttribute("aria-pressed", extra.has(id) ? "true" : "false");
      draw();
    });
    b.style.setProperty("--line", STYLE[id].color);
    lineButtons[id] = b;
    list.appendChild(b);
  }
  also.append(more, list);
  // Links in the text open the extra lines and switch one on: data-race-line="<method id>".
  for (const a of document.querySelectorAll("a[data-race-line]")) {
    a.addEventListener("click", () => {
      const id = a.dataset.raceLine;
      if (list.hidden) more.click();
      if (task !== "cifar10") document.querySelector("#race-task button").click();
      if (!extra.has(id)) lineButtons[id].click();
    });
  }

  draw();
  caption();
  stop();
}

// Figure 2: the tasks of the zoo, and the two test tasks no part of the denoiser's training saw.
function figureZoo() {
  const pics = get("pictures");
  const box = document.getElementById("zoo-pictures");
  if (!pics || !pics.tasks) { box.appendChild(pendingChip()); return; }
  const t = pics.tasks;
  const PEOPLE = new Set(["baby", "boy", "girl", "man", "woman"]);  // named, not shown
  const name = (c) => t.cifar100_names[c].replace(/_/g, " ");
  let net = 0;
  const top = make("div", "zoo-net");
  box.appendChild(top);
  const draw = () => {
    top.textContent = "";
    const k = t.classes_per_label[net];
    const head = make("p", "pic-head");
    head.textContent = `Zoo network ${net + 1} of ${t.groups.length}: ten labels, each the union of ${k} CIFAR-100 class${k > 1 ? "es" : ""}; ` +
      `accuracy on its own task ${t.zoo_accuracy[net].toFixed(1)}%`;
    top.appendChild(head);
    const grid = make("div", "zoo-grid");
    t.groups[net].forEach((classes, labelIndex) => {
      const col = make("div", "zoo-label");
      col.appendChild(make("div", "pic-class", `label ${labelIndex + 1}`));
      const members = classes.filter((c) => c >= 0);
      for (const c of members.slice(0, 3)) {
        const cell = make("div", "zoo-cell");
        if (PEOPLE.has(t.cifar100_names[c])) cell.appendChild(make("div", "tile placeholder-tile", name(c)));
        else cell.appendChild(tile(t.cifar100_sprite, 2 * c, name(c)));
        cell.appendChild(make("div", "tile-name", name(c)));
        col.appendChild(cell);
      }
      if (members.length > 3) col.appendChild(make("div", "tile-name more", `+ ${members.slice(3).map(name).join(", ")}`));
      grid.appendChild(col);
    });
    top.appendChild(grid);
  };
  document.getElementById("zoo-next").addEventListener("click", () => { net = (net + 1) % t.groups.length; draw(); });
  draw();

  const strip = (title, sheet, names) => {
    const block = make("div", "zoo-strip");
    block.appendChild(make("p", "pic-head", title));
    const grid = make("div", "strip-grid");
    names.forEach((n, i) => {
      const cell = make("div", "zoo-cell");
      cell.append(tile(sheet, i, n), make("div", "tile-name", n));
      grid.appendChild(cell);
    });
    block.appendChild(grid);
    return block;
  };
  const tests = make("div", "zoo-tests");
  tests.appendChild(strip("CIFAR-10: the task of Figure 1. Never seen by the denoiser or its zoo",
    t.cifar10_sprite, pics.class_names.map((n) => SHORT_CLASS[n] || n)));
  tests.appendChild(strip("SVHN: house numbers. Never seen by the denoiser or its zoo, nor used to choose our settings",
    t.svhn_sprite, Array.from({ length: t.svhn_sprite.columns * t.svhn_sprite.rows }, () => "")));
  box.appendChild(tests);
  // a check for the careful reader, folded away: of the near duplicates, one CIFAR-100 photo is a training photo
  // (removed from the zoo's tasks), three are test photos, which the zoo never trains on (Appendix B, «The zoo»)
  const dup = make("details", "zoo-strip zoo-dup");
  dup.appendChild(make("summary", null, `The ${t.duplicates_sprite.rows} CIFAR-100 photos that nearly duplicate a CIFAR-10 photo`));
  dup.appendChild(make("p", "pic-head", "One is a CIFAR-100 training photo and was removed from the zoo's tasks; three are CIFAR-100 " +
    "test photos, which the zoo never trains on."));
  const pairs = make("div", "dup-grid");
  for (let i = 0; i < t.duplicates_sprite.rows; i++) {
    const pair = make("div", "dup-pair");
    for (const [j, source] of [[2 * i, "CIFAR-10"], [2 * i + 1, "CIFAR-100"]]) {
      const cell = make("div", "zoo-cell");
      cell.append(make("div", "tile-name", source), tile(t.duplicates_sprite, j, source));
      pair.appendChild(cell);
    }
    pairs.appendChild(pair);
  }
  dup.appendChild(pairs);
  box.appendChild(dup);
}

// Figure 4: the toy. Everything here is computed in the page: a zoo of points on an arc, the exact denoiser of a
// mixture of small Gaussians centred on them, a stretched quadratic loss, and two paths of plain gradient descent from
// the same start, one on the point, one on y through the denoiser. Not an experiment of the post.
function figureToy() {
  const LEVELS = [0, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.7];
  const SPREAD = 0.15, R = 3, LIFT = -1.6;
  // The loss of the new task: a narrow valley along the arc of the zoo, curvature 100 across it and 1 along it, with
  // its minimum on the arc at angle 0.35π. Every gradient carries Gaussian noise of size 1, like a mini-batch gradient.
  const ACROSS = 100, ALONG = 1, AT = 0.35 * Math.PI, NOISE = 1;
  // Each method gets its own step size: the one of this grid whose mean loss over RUNS noisy runs first falls to TARGET.
  const GRID = Array.from({ length: 13 }, (_, k) => 0.002 * 2 ** k), RUNS = 16, STEPS = 300, TARGET = 0.05;
  const onArc = (a, r = R) => [r * Math.cos(Math.PI * a), r * Math.sin(Math.PI * a) + LIFT];
  const zoo = Array.from({ length: 40 }, (_, i) => onArc(0.2 + 0.6 * i / 39));
  const loss = (p) => {
    const [x, y] = [p[0], p[1] - LIFT];
    const u = R * (Math.atan2(y, x) - AT);
    return 0.5 * (ACROSS * (Math.hypot(x, y) - R) ** 2 + ALONG * u * u);
  };
  const grad = (p) => {  // through r = |q| and a = atan2(q): dr/dq = q / r, da/dq = (−q_y, q_x) / r²
    const [x, y] = [p[0], p[1] - LIFT];
    const r = Math.hypot(x, y);
    const [dr, da] = [ACROSS * (r - R), ALONG * R * R * (Math.atan2(y, x) - AT)];
    return [dr * x / r - da * y / (r * r), dr * y / r + da * x / (r * r)];
  };
  // The exact denoiser at level t: y is read as a clean point seen through noise of size s = tan(πt/2) (the post's
  // step 1: the input is α·y at noise σ, and σ/α = tan(πt/2)). For a mixture of Gaussians of spread SPREAD on the dots
  // the posterior mean is D(y) = c·y + (1 − c)·m(y), c = SPREAD² / (SPREAD² + s²), m the dots weighted by how likely y is
  // under each; its Jacobian is c·I + (1 − c)·Cov(dots under those weights) / (SPREAD² + s²), symmetric.
  const denoise = (y, t) => {
    const s = Math.tan(Math.PI * t / 2);
    if (s === 0) return { x: y.slice(), J: [1, 0, 1], c: 1 };
    const v = SPREAD * SPREAD + s * s, c = SPREAD * SPREAD / v;
    let top = -Infinity;
    const logw = zoo.map((p) => { const l = -((y[0] - p[0]) ** 2 + (y[1] - p[1]) ** 2) / (2 * v); top = Math.max(top, l); return l; });
    let sum = 0, m0 = 0, m1 = 0, s00 = 0, s01 = 0, s11 = 0;
    zoo.forEach((p, i) => {
      const w = Math.exp(logw[i] - top);
      sum += w; m0 += w * p[0]; m1 += w * p[1]; s00 += w * p[0] * p[0]; s01 += w * p[0] * p[1]; s11 += w * p[1] * p[1];
    });
    [m0, m1] = [m0 / sum, m1 / sum];
    const k = (1 - c) / v;
    return { x: [c * y[0] + (1 - c) * m0, c * y[1] + (1 - c) * m1], c,
      J: [c + k * (s00 / sum - m0 * m0), k * (s01 / sum - m0 * m1), c + k * (s11 / sum - m1 * m1)] };
  };
  // One run of gradient descent on y; the loss is taken at the denoiser's guess (at t = 0, at the point itself).
  const run = (from, t, rate, seed, path) => {
    let state = seed;
    const gauss = () => {  // a fixed sequence of noise per seed, the same for both methods
      state = (state * 1103515245 + 12345) % 2147483648; const u = (state + 1) / 2147483649;
      state = (state * 1103515245 + 12345) % 2147483648; const w = state / 2147483648;
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w);
    };
    let y = from.slice();
    const losses = [];
    for (let k = 0; k <= STEPS; k++) {
      const d = denoise(y, t);
      const l = loss(d.x);
      losses.push(Number.isFinite(l) && l < 1e6 ? l : Infinity);
      if (path) path.push(d.x);
      if (!Number.isFinite(losses[k])) { while (losses.length <= STEPS) losses.push(Infinity); break; }
      const g = grad(d.x).map((v) => v + NOISE * gauss());
      y = [y[0] - rate * (d.J[0] * g[0] + d.J[1] * g[1]), y[1] - rate * (d.J[1] * g[0] + d.J[2] * g[1])];
    }
    return losses;
  };
  // Mean loss over the noisy runs at every step, and the first step at which it reaches the target.
  const tune = (from, t) => GRID.map((rate) => {
    const mean = new Array(STEPS + 1).fill(0);
    for (let r = 0; r < RUNS; r++) run(from, t, rate, 1000 + 17 * r).forEach((l, k) => { mean[k] += l / RUNS; });
    const hit = mean.findIndex((l) => l <= TARGET);
    return { rate, mean, steps: hit < 0 ? null : hit };
  });
  const best = (grid) => grid.reduce((a, g) => (g.steps !== null && (a.steps === null || g.steps < a.steps) ? g : a), grid[0]);

  const DEFAULT = onArc(0.75, R + 0.3);
  let start = DEFAULT.slice();
  const slider = document.getElementById("toy-level");
  slider.max = LEVELS.length - 1;
  slider.value = LEVELS.indexOf(0.4);
  const box = document.getElementById("toy-plot");
  const readoutBox = document.getElementById("toy-readout");
  const world = { x: [-3.1, 3.7], y: [-0.4, 2.4] };
  const lossSpec = { aria: "Mean loss against steps, each method with its best step size", height: 300, narrowHeight: 220, right: 16,
    x: { type: "linear", domain: [0, STEPS], label: "steps", tipLabel: "step" },
    y: { domain: [-2.5, 1.5], ticks: [-2, -1, 0, 1], label: "mean loss (log scale)", format: (v) => (v >= 0 ? String(10 ** v) : (10 ** v).toFixed(-v)) },
    lines: [{ y: Math.log10(TARGET), label: `target ${TARGET}`, labelRight: true }], series: [] };  // above the line, at the right, where both paths are already lower
  const lossChart = lineChart(document.getElementById("toy-loss"), lossSpec);
  let plainGrid = null, plainFrom = null;

  const draw = (quick) => {
    const t = LEVELS[Number(slider.value)];
    document.getElementById("toy-level-value").textContent = t === 0 ? "0 (no denoising)" : `t = ${t}`;
    if (!plainGrid || plainFrom !== start) { plainGrid = tune(start, 0); plainFrom = start; }
    const throughGrid = t === 0 ? plainGrid : tune(start, t);
    const [plainBest, throughBest] = [best(plainGrid), best(throughGrid)];
    const plain = [], through = [];
    run(start, 0, plainBest.rate, 1000, plain);
    run(start, t, throughBest.rate, 1000, through);

    box.textContent = "";
    const width = Math.max(260, box.clientWidth || 600);
    const height = Math.round(width * (world.y[1] - world.y[0]) / (world.x[1] - world.x[0]));
    const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": "Two noisy paths of gradient descent in a plane with a zoo of points on an arc" }, box);
    const X = scale("linear", world.x, [0, width]), Y = scale("linear", world.y, [height, 0]);
    const pt = (p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`;
    // loss contours: 0.5·(ACROSS·dr² + ALONG·(R·da)²) = L, a thin band around the arc
    for (const level of [0.05, 0.2, 0.5, 1, 2]) {
      const U = Math.sqrt(2 * level / ALONG), points = [];
      for (const side of [1, -1]) {
        for (let k = 0; k <= 60; k++) {
          const u = side * U * Math.cos(Math.PI * k / 60);
          const dr = side * Math.sqrt(Math.max(0, (2 * level - ALONG * u * u) / ACROSS));
          const a = AT + u / R;
          points.push([(R + dr) * Math.cos(a), (R + dr) * Math.sin(a) + LIFT]);
        }
      }
      el("polygon", { points: points.map(pt).join(" "), class: "toy-contour" }, svg);
    }
    for (const p of zoo) el("circle", { cx: X(p[0]), cy: Y(p[1]), r: 2, class: "toy-zoo" }, svg);
    const centre = onArc(AT / Math.PI), cross = 6;
    el("path", { d: `M${X(centre[0]) - cross},${Y(centre[1]) - cross} l${2 * cross},${2 * cross} m0,${-2 * cross} l${-2 * cross},${2 * cross}`, class: "toy-min" }, svg);
    const line = (points, color, upTo) => {
      const shown = points.slice(0, upTo + 1).filter((p) => p.every(Number.isFinite));
      el("polyline", { points: shown.map(pt).join(" "), fill: "none", stroke: color, "stroke-width": 2, class: "toy-path", "stroke-linejoin": "round" }, svg);
    };
    // each path up to the step at which its mean loss reaches the target (or to the end)
    line(plain, C.plain, plainBest.steps === null ? STEPS : plainBest.steps);
    if (t > 0) {
      el("line", { x1: X(start[0]), y1: Y(start[1]), x2: X(through[0][0]), y2: Y(through[0][1]), stroke: C.ours, "stroke-width": 1.5, "stroke-dasharray": "4 3" }, svg);
      line(through, C.ours, throughBest.steps === null ? STEPS : throughBest.steps);
    }
    el("circle", { cx: X(start[0]), cy: Y(start[1]), r: 8, class: "toy-start" }, svg);
    const labelAt = (p, textValue, color, dy) => {
      const g = el("g", {}, svg);
      const tt = text(g, X(p[0]), Y(p[1]) + dy, textValue, { "text-anchor": "middle", class: "direct-label", fill: color });
      const b = tt.getBBox();
      if (b.x < 2) tt.setAttribute("x", X(p[0]) + (2 - b.x));
      if (b.x + b.width > width - 2) tt.setAttribute("x", X(p[0]) - (b.x + b.width - width + 2));
      const b2 = tt.getBBox();
      g.insertBefore(el("rect", { x: b2.x - 3, y: b2.y - 1, width: b2.width + 6, height: b2.height + 2, class: "label-halo" }), tt);
    };
    labelAt(start, "start", "var(--ink)", -14);
    labelAt(onArc(0.35, R - 0.75), "minimum of the loss", "var(--ink-2)", 4);
    labelAt(onArc(0.62, R + 0.3), "the zoo", "var(--ink-2)", 0);

    const log = (values) => values.map((v) => (Number.isFinite(v) ? Math.log10(Math.max(v, 1e-3)) : null));
    const steps = Array.from({ length: STEPS + 1 }, (_, k) => k);
    lossSpec.series = [
      { id: "plain", label: `Plain gradient descent, step ${plainBest.rate}`, color: C.plain, textColor: TEXT.plain, kind: "curve", visible: true, x: steps, y: log(plainBest.mean), width: 2,
        tag: { at: Math.min(120, STEPS), dy: -12, anchor: "start", text: "plain gradient descent" } },
      { id: "through", label: `Through the denoiser, step ${throughBest.rate}`, color: C.ours, textColor: TEXT.ours, kind: "curve", visible: t > 0, x: steps, y: log(throughBest.mean), width: 2,
        tag: { at: 40, dx: 4, dy: 16, anchor: "start", text: "through the denoiser" } }];
    lossChart.redraw();

    // The line under the charts says, for the current start and level, which path gets to the target first.
    const said = (g) => (g.steps === null ? "does not reach it" : `${g.steps} steps`);
    readoutBox.textContent = "";
    const row = (color, words) => { const span = make("span", "toy-row"); if (color) span.appendChild(lineKey({ color })); span.append(words); return span; };
    let verdict;
    if (t === 0) verdict = "At level 0 the denoiser returns the point itself: the two paths are one.";
    else if (throughBest.steps === null && plainBest.steps === null) verdict = `From this start neither path reaches ${TARGET} within ${STEPS} steps.`;
    else if (plainBest.steps === null || (throughBest.steps !== null && throughBest.steps < plainBest.steps)) verdict = `From this start the path through the denoiser gets to ${TARGET} first.`;
    else if (throughBest.steps === plainBest.steps) verdict = `From this start both paths get to ${TARGET} at the same step.`;
    else verdict = `From this start plain descent gets to ${TARGET} first.`;
    readoutBox.append(make("strong", "toy-verdict", verdict));
    readoutBox.append(row(C.plain, `Plain gradient descent, best step ${plainBest.rate}: ${said(plainBest)}.`));
    if (t > 0) readoutBox.append(row(C.ours, `Through the denoiser, best step ${throughBest.rate}: ${said(throughBest)}.`));
  };

  // drag or tap anywhere to move the start; the step sizes are tuned again when the pointer is let go
  let dragging = false;
  const moveTo = (e) => {
    const svg = box.querySelector("svg");
    const rect = svg.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / rect.width, fy = (e.clientY - rect.top) / rect.height;
    start = [world.x[0] + fx * (world.x[1] - world.x[0]), world.y[1] - fy * (world.y[1] - world.y[0])];
    // while dragging only the start circle follows; tuning both step sizes takes a moment, so it waits for the release
    const circle = svg.querySelector(".toy-start");
    if (circle) { circle.setAttribute("cx", fx * svg.viewBox.baseVal.width); circle.setAttribute("cy", fy * svg.viewBox.baseVal.height); }
  };
  box.addEventListener("pointerdown", (e) => { dragging = true; box.setPointerCapture(e.pointerId); moveTo(e); });
  box.addEventListener("pointermove", (e) => { if (dragging) moveTo(e); });
  box.addEventListener("pointerup", () => { if (dragging) { dragging = false; draw(); } });
  box.addEventListener("pointercancel", () => { dragging = false; });
  slider.addEventListener("input", () => draw());
  document.getElementById("toy-reset").addEventListener("click", () => { start = DEFAULT.slice(); draw(); });
  draw();
  new ResizeObserver(() => { if (box.clientWidth && box.clientWidth !== box._w) { box._w = box.clientWidth; draw(); } }).observe(box);
}

// Figure 5: how much denoising. Steps to the target by noise level, and what the denoiser makes of random networks.
function figureLevels() {
  const levels = get("controls.levels");
  const rows = levels.rows;
  const slider = document.getElementById("level-slider");
  const comment = (level) => (level === 0 ? "No denoiser at all: the same Adam step on the latents, with no model in the loop."
    : level <= 0.1 ? "Too little: the denoiser barely moves the point, and the run looks like plain Adam."
    : level < 0.4 ? "Getting there: the whole run speeds up, start to finish."
    : level === 0.4 ? "The setting we use."
    : level === 0.5 ? "A slightly faster start, a slightly slower finish."
    : "Too much: the start is still fast, but the late part of the run slows down.");
  const on = rows.filter((r) => r.level > 0);
  const zero = rows.find((r) => r.level === 0);
  const ticks = rows.map((r) => r.level);
  const spec = { aria: "Steps to the target by noise level", height: 280, narrowHeight: 240,
    x: { type: "linear", domain: [-0.02, 0.74], ticks: ticks.filter((v) => v !== 0.05), narrowTicks: ticks.filter((v) => v !== 0.05 && v !== 0.1), label: "noise level the denoiser is told to assume",
      tipLabel: "noise level", format: (v) => (v === 0 ? "0" : String(v)) },
    y: { domain: [0, 2800], label: "steps to 66%", format: int },
    series: [
      { id: "levels", label: "Through the denoiser, 30M", color: C.m30, kind: "points", join: true, visible: true,
        x: on.map((r) => r.level), y: on.map((r) => r.steps[1]) },
      { id: "zero", label: "No denoiser (separate program)", color: C.m30, kind: "points", hollow: true, visible: true, x: [0], y: [zero.steps[1]],
        textColor: TEXT.m30, tag: { at: 0, dx: 2, dy: 20, anchor: "start", text: "no denoiser" } }],
    // the baseline's line in its own colour, its name in the right margin, where neither the slider's line nor the
    // tooltip goes
    right: 112, narrowRight: 92,
    lines: [{ y: levels.baseline_test, label: "tuned latent\nAdam, the\nsame runs", color: C.bar, textColor: TEXT.bar, dash: true, labelOutside: true }],
    onClick: (x) => {  // a click on the chart picks the nearest measured level
      let best = 0;
      rows.forEach((r, i) => { if (Math.abs(r.level - x) < Math.abs(rows[best].level - x)) best = i; });
      slider.value = best;
      update();
    } };
  const chart = lineChart(document.getElementById("level-plot"), spec);

  // What the 30M denoiser makes of a random network at the chosen level, before any step: one sentence of numbers.
  const guess = (get("pictures.guess") || {})["30M"];
  const pictureBox = document.getElementById("level-guess");
  const drawGuess = (li) => {
    if (!guess) return;
    const level = get("pictures.levels")[li];
    const final = guess.accuracy_after_3000_steps[0];
    pictureBox.textContent = level === 0
      ? `No denoiser: the “guess” is the random start itself, at ${guess.accuracy[0][li].toFixed(1)}% accuracy (chance: 10%). ` +
        `After 3,000 steps through the 30M denoiser at level 0.4 this network reaches ${final.toFixed(1)}%.`
      : `One random network (exploration seed 3001) and the 30M denoiser at level ${level}, before any step: the guess moves ` +
        `all the weights by ${guess.change_all_weights[0][li].toFixed(2)} of their norm, and it classifies ` +
        `${guess.accuracy[0][li].toFixed(1)}% of the test images correctly (chance: 10%). The guess is not a trained network; ` +
        `after 3,000 steps through this denoiser (level 0.4) the same network reaches ${final.toFixed(1)}%.`;
  };

  const update = () => {
    const chosen = rows[Number(slider.value)];
    spec.vlines = [{ x: chosen.level, color: "var(--ink-3)" }];
    chart.redraw();
    document.getElementById("level-value").textContent = chosen.level === 0 ? "no denoiser" : `t = ${chosen.level}`;
    readout(document.getElementById("level-readout"), chosen.level === 0 ? "No denoiser" : `Noise level ${chosen.level}`, [
      ["Steps to 66%, test images", stepsPair({ median: chosen.steps[1], reached: chosen.reached[1], runs: 16 })],
      ["Fewer steps than with no denoiser", chosen.level === 0 ? "–" : FORMATS.x2(zero.steps[1] / chosen.steps[1])],
      ["Fewer steps than tuned latent Adam", FORMATS.x2(levels.baseline_test / chosen.steps[1])],
      ["Accuracy after 100 steps", chosen.accuracy[0] === null ? "not recorded" : FORMATS.pct1(chosen.accuracy[0])],
      ["Accuracy after 1,000 steps", FORMATS.pct1(chosen.accuracy[2])],
      ["Accuracy after 3,000 steps", FORMATS.pct1(chosen.accuracy[4])],
    ], comment(chosen.level));
    const li = get("pictures.levels") ? get("pictures.levels").indexOf(chosen.level) : -1;
    if (li >= 0) drawGuess(li);
  };
  slider.max = rows.length - 1;
  slider.value = rows.findIndex((r) => r.level === 0.4);
  slider.addEventListener("input", update);
  update();
}

// Figure 6: move the finish line. Left, the ratio against the target on all three tasks; right, steps to the chosen
// target for every method on the chosen task.
function figureFinish() {
  let task = "cifar10";
  let target = get("results.tasks.cifar10.main");
  // two sets of runs: the reporting runs, and fresh runs whose order was written down before they ran; each task opens
  // on the set the text quotes (the held-out classes: the fresh runs)
  const DEFAULT_RUNS = { cifar10: "tasks", heldout: "fresh", svhn: "tasks" };
  let runs = DEFAULT_RUNS[task];
  const dataOf = (t) => get(`results.${runs}.${t}`);

  // every number is written at the end of its bar, so the bars carry no tooltip that could cover the names
  const spec = { rows: [], x: { label: "steps to the target (median over runs)" }, aria: "Steps to the target per method", labelsAbove: true, noTip: true };
  const chart = barChart(document.getElementById("finish-plot"), spec);
  const update = () => {
    const data = dataOf(task);
    const cell = (id) => data.rows[id].steps.test[String(target)];
    const versus = (id) => data.rows[id].against_bar.test[String(target)];
    // one scale for every target of a task, so that moving the target moves the bars, not the axis
    const longest = Math.max(1, ...ORDER.flatMap((id) => data.thresholds.map((th) => data.rows[id].steps.test[String(th)].median || 0)));
    spec.x.domain = [0, longest * 1.12];
    spec.rows = ORDER.map((id) => {
      const v = versus(id), c = cell(id);
      return { label: label(id), value: c.median, end: stepsText(c), endShort: isNum(c.median) ? int(c.median) : null,
        pending: stepsText(c), color: STYLE[id].color, outline: Boolean(STYLE[id].dash),
        note: id.startsWith("ours") && isNum(v.ratio) ? `${FORMATS.x2(v.ratio)} fewer steps than tuned latent Adam` : "" };
    });
    chart.redraw();
  };
  const controls = () => {
    const data = dataOf(task);
    if (!data.thresholds.includes(target)) target = data.main;
    choices(document.getElementById("finish-runs"), [["tasks", "Reporting runs"], ["fresh", "Fresh runs"]], runs, (r) => { runs = r; controls(); update(); });
    choices(document.getElementById("finish-task"), TASKS.map((id) => [id, TASK_BUTTON[id]]), task,
      (t) => { task = t; runs = DEFAULT_RUNS[t]; controls(); update(); });
    choices(document.getElementById("finish-target"), data.thresholds.map((t) => [t, `${t}%`]), target, (t) => { target = t; update(); });
  };
  // Links in the text set the figure: data-finish="task:target", on the set of runs the text quotes for that task.
  for (const a of document.querySelectorAll("a[data-finish]")) {
    a.addEventListener("click", () => {
      const [t, th] = a.dataset.finish.split(":");
      task = t;
      runs = DEFAULT_RUNS[t];
      target = Number(th);
      controls();
      update();
    });
  }
  controls();
  update();
}

// Figure 6: new datasets, no tuning. One small race per dataset (every dataset in results.other), with the median of
// each method, the target and the ratio; the lead sentence is written from the data.
function figureOther() {
  const other = get("results.other") || {};
  const names = Object.keys(other);
  const box = document.getElementById("other-plots");
  const end = get("results.steps_run");
  const versus = (d) => d.rows.ours_300_adam.against_bar.test[String(d.main)];
  const all = names.every((t) => isNum(versus(other[t]).ratio) && versus(other[t]).ratio > 1);
  document.getElementById("other-lead").textContent = all
    ? `On ${names.length === 2 ? "both" : `all ${FORMATS.word(names.length)}`} new datasets the denoiser, with the settings of CIFAR-10 untouched, ` +
      "reaches the target in fewer steps than tuned latent Adam tuned for that dataset."
    : "The denoiser with the settings of CIFAR-10 untouched, against tuned latent Adam tuned for each dataset.";
  for (const t of names) {
    const d = other[t];
    const v = versus(d);
    const panel = make("div", "other-panel");
    const head = make("p", "other-head");
    head.append(make("strong", null, d.label), ` ${d.what}: `, make("strong", "other-ratio", `${v.ratio.toFixed(1)}× fewer steps`));
    const plot = make("div", "plot");
    plot.id = `other-${t}`;
    panel.append(head, plot);
    box.appendChild(panel);
    const barId = d.drawn_bar;
    const full = Object.fromEntries(d.series.map((s) => [s.id, s]));
    const cell = (id) => d.rows[id].steps.test[String(d.main)];
    const bottom = Math.floor(Math.min(...d.series.map((s) => s.median[1])) / 10) * 10;
    lineChart(plot, { aria: `${d.label}: test accuracy against steps`, height: 200, narrowHeight: 190, right: 14, narrowRight: 14,
      x: { type: "linear", domain: [0, end], ticks: [0, 1000, 2000, 3000], label: "steps", tipLabel: "step", snap: 10 },
      y: { domain: [bottom, 100], label: "test accuracy, %", format: (x) => `${x}` },
      lines: [{ y: d.main, label: `target ${d.main}%`, labelRight: true, labelBelow: true }],
      series: [
        { id: "bar", label: "Tuned latent Adam (median)", ...STYLE.bar, kind: "curve", visible: true, width: 2.2, x: full[barId].steps, y: full[barId].median },
        { id: "ours", label: "Through the denoiser (median)", ...STYLE.ours_300_adam, kind: "curve", visible: true, width: 2.2,
          x: full.ours_300_adam.steps, y: full.ours_300_adam.median }],
      marks: ["ours_300_adam", "bar"].map((id) => ({ x: cell(id).median, color: STYLE[id].color, label: int(cell(id).median) })) });
  }
}

// Figure 8: the denoiser taken out after step K. Top: steps to 66% per row, with the share of the lead each row keeps;
// bottom: the median accuracy curves. Every sentence about this experiment is written here from the data: the lead
// of the caption, the sentence of section 5, the item of the summary and the line of Appendix B.
function figureOff() {
  const off = get("results.off_at");
  if (!off) return;
  const full = off.full, bar = off.bar;
  const ks = off.ks.slice().sort((x, y) => x - y);
  const med = (K) => off.rows[K].cell.median;
  const lead = bar.cell.median - full.cell.median;
  const keeps = (m) => Math.round(100 * (bar.cell.median - m) / lead);
  const apart = (c, d) => c.interval && d.interval && c.interval[1] !== null && d.interval[1] !== null && (c.interval[0] > d.interval[1] || d.interval[0] > c.interval[1]);
  // every row slower than the full method, and the later the denoiser goes out, the fewer the steps
  const slower = ks.every((K) => !isNum(med(K)) || med(K) > full.cell.median);
  const ordered = ks.every((K, i) => i === 0 || (isNum(med(K)) && (!isNum(med(ks[i - 1])) || med(K) <= med(ks[i - 1]))));

  // One shade from grey (out earliest) to the blue of the full method (out latest).
  const shade = (K) => { const i = ks.indexOf(K); return `color-mix(in srgb, var(--s1) ${Math.round(20 + 60 * i / Math.max(1, ks.length - 1))}%, var(--ink-3))`; };
  const rowIds = ["full", ...ks.slice().reverse().map((K) => `off${K}`), "bar"];  // a ladder: fastest at the top
  const info = (id) => {
    if (id === "full") return { label: "Through the denoiser, never taken out", short: "never taken out", color: C.ours, d: full };
    if (id === "bar") return { label: "Tuned latent Adam", short: "tuned latent Adam", color: C.bar, d: bar };
    const K = Number(id.slice(3));
    return K === 0 ? { label: "Denoiser on step 0 only", short: "on step 0 only", color: shade(K), d: off.rows[K], K }
      : { label: `Taken out after step ${int(K)}`, short: `out after step ${int(K)}`, color: shade(K), d: off.rows[K], K };
  };
  let selected = ks.includes(100) ? "off100" : `off${ks[ks.length - 1]}`;
  let hovered = null;

  // Part 1: steps to 66% per row, median and 95% interval as in Figure 10; above, a bracket over the whole lead of the
  // method; right of every row, in grey, the share of that lead it keeps.
  const rowsSpec = { aria: "Steps to 66% when the denoiser is taken out after a given step, 50 runs per row", topExtra: 30,
    x: { label: "steps to 66% (median of 50 runs, 95% interval)", domain: [600, 2600] },
    vlines: [{ x: full.cell.median, color: C.ours }, { x: bar.cell.median, color: C.bar }],
    rows: rowIds.map((id) => { const r = info(id), c = r.d.cell;
      const share = r.K !== undefined && isNum(c.median) ? Math.max(0, keeps(c.median)) : null;
      return { id, label: r.label, strong: r.K === 0, color: r.color, value: c.median, lo: c.interval ? c.interval[0] : null, hi: c.interval ? c.interval[1] : null,
        end: isNum(c.median) ? int(c.median) : "not reached", share }; }),
    annotate: (svg, xs, box) => {
      const [a, b] = [xs(full.cell.median), xs(bar.cell.median)], y = box.top - 14;
      el("line", { x1: a, x2: b, y1: y, y2: y, class: "ratio-tick" }, svg);
      for (const x of [a, b]) el("line", { x1: x, x2: x, y1: y, y2: y + 6, class: "ratio-tick" }, svg);
      text(svg, (a + b) / 2, y - 5, `the whole lead: ${int(lead)} steps`, { "text-anchor": "middle", class: "ref-label strong" });
      for (const row of rowsSpec.rows) {
        if (row.share === null) continue;
        const x = box.narrow ? box.right : box.right + 64, yy = box.rows[row.id] + (box.narrow ? -14 : 4);
        text(svg, x, yy, row.share > 0 ? `keeps ${row.share}%` : "keeps none", { "text-anchor": box.narrow ? "end" : "start", class: "keeps" });
      }
    },
    onSelect: (id) => { selected = id; rowsSpec.selected = id; rowsChart.redraw(); drawCurves(); },
    onHover: (id) => { hovered = id; drawCurves(); } };
  rowsSpec.selected = selected;
  const rowsChart = dotChart(document.getElementById("off-rows"), rowsSpec);

  // Part 2: the median accuracy curves, close up around the target. The picked row is bold and named; ticks on the
  // target line mark where it, the full method and tuned latent Adam reach 66%; a dot where the denoiser goes out.
  const curveSpec = { aria: "Median test accuracy when the denoiser is taken out after a given step", height: 300, narrowHeight: 240, right: 20, narrowRight: 12,
    x: { type: "linear", domain: [0, 2400], label: "steps", tipLabel: "step", snap: 10 },
    y: { domain: [30, 72], ticks: [30, 40, 50, 60, 66, 70], label: "test accuracy, %" },
    lines: [{ y: 66, label: "target 66%", labelRight: true, labelBelow: true }], series: [] };
  // on a narrow chart the right end of the target line is taken by the step counts: the label goes to the left end
  if (document.getElementById("off-plot").clientWidth < 520) curveSpec.lines = [{ y: 66, label: "target 66%", labelX: 20, labelAnchor: "start", labelBelow: true }];
  const curves = lineChart(document.getElementById("off-plot"), curveSpec);
  function drawCurves() {
    const pick = hovered || selected;
    const p = info(pick);
    curveSpec.series = rowIds.slice().reverse().map((id) => {
      const r = info(id), on = id === pick, fixed = id === "full" || id === "bar";
      return { id, label: `${r.label} (median)`, color: r.color, kind: "curve", visible: true, x: r.d.steps, y: r.d.median,
        width: on ? 3 : fixed ? 2.2 : 1.4, opacity: on || fixed ? 1 : 0.35 };
    });
    curveSpec.marks = [...new Set(["full", pick, "bar"])].map((id) => ({ x: isNum(info(id).d.cell.median) ? info(id).d.cell.median : null,
      color: info(id).color, label: isNum(info(id).d.cell.median) ? int(info(id).d.cell.median) : "" }));
    const name = `${p.short}${isNum(p.d.cell.median) ? `: ${int(p.d.cell.median)} steps to 66%` : ""}`;
    curveSpec.annotate = (svg, xs, ys, box) => {
      for (const K of ks) {
        const r = off.rows[K], k = r.steps.findIndex((x) => x >= K), on = `off${K}` === pick;
        if (k >= 0 && r.median[k] >= 30) el("circle", { cx: xs(r.steps[k]), cy: ys(r.median[k]), r: on ? 4.5 : 3, fill: "var(--surface)",
          stroke: on ? "var(--ink)" : "var(--ink-3)", "stroke-width": 1.5 }, svg);
      }
      // the name of the picked curve: at the top right of the plot on a wide chart, under the chart on a narrow one
      if (!box.narrow) text(svg, box.right - 4, box.top + 12, name, { "text-anchor": "end", class: "direct-label halo", style: `fill: ${pick === "bar" ? TEXT.bar : pick === "full" ? TEXT.ours : "var(--ink)"}` });
    };
    curves.redraw();
    const under = document.getElementById("off-pick");
    under.textContent = document.getElementById("off-plot").clientWidth < 520 ? `Bold: ${name}.` : "";
  }
  drawCurves();

  // The caption's lead: a conclusion only when every row is slower than the full method and the order follows K.
  document.getElementById("off-lead").textContent = slower && ordered
    ? "The longer the denoiser stays in the loop, the sooner the target."
    : "Steps to 66% when the denoiser is taken out after a given step.";

  // The continuation after the hand-over, from the file names: tuned latent Adam itself (shell return, read-out) or not.
  const rows = ks.map((K) => off.rows[K]);
  const allShell = rows.every((r) => r.shell);
  const tuning = get("controls.off_at_shell_tuning");
  // what the continuation shares with tuned latent Adam and where it differs, from the settings of the rows
  const tuned = get("controls.baseline_grid.chosen");
  const warm = rows.some((r) => r.warm);
  const sameStep = rows.every((r) => r.lr === tuned.step), sameMean = rows.every((r) => r.mean === tuned.averaging);
  const continuation = (allShell
    ? "After the hand-over the run is latent Adam as tuned latent Adam runs it: put back on the shell for the first 1,500 steps"
    : "After the hand-over latent Adam runs without the return to the shell that tuned latent Adam uses for its first 1,500 steps") +
    (sameMean ? `, read out through the same running mean ${tuned.averaging}` : rows.every((r) => r.mean) ? `, read out through a running mean (${[...new Set(rows.map((r) => r.mean))].join(", ")})` : "") +
    (warm ? ", its step growing from zero over a short warm-up." : ".");
  const chosen = allShell
    ? ` The step and the warm-up were chosen for each K on the 16 exploration runs, by the fewest steps to 66%` +
      (tuning && isNum(tuning.settings) ? `, among ${tuning.settings} settings.` : ".")
    : ` The step and the warm-up were chosen on the 16 exploration runs, among ${get("controls.off_at_tuning.settings")} settings, by the fewest steps to 66% when taken out after step 100 or 400.`;
  document.getElementById("off-how").textContent = `Reporting seeds ${off.seeds}, the runs of Figure 1: the first K steps are the method of the post` +
    (ks.includes(0) ? " (K = 0: only the denoiser's first guess). " : ". ") + `${continuation}${chosen} The settings of every row are in Appendix B.`;
  const differs = [...(sameStep ? [] : ["its step"]), ...(warm ? ["the warm-up"] : []), ...(sameMean ? [] : ["its read-out"]), ...(allShell ? [] : ["the missing return to the shell"])];
  document.getElementById("off-appendix").textContent = continuation + chosen +
    ` Besides its starting point it differs from tuned latent Adam ${differs.length ? `in ${differs.join(", ").replace(/, ([^,]*)$/, " and $1")}` : "in nothing"}.`;
  // the settings of every row, one neutral line in Appendix B
  document.getElementById("off-appendix").textContent += " Step and warm-up after the hand-over: " +
    ks.map((K) => `K = ${int(K)}: ${off.rows[K].lr}, ${off.rows[K].warm ? `${int(off.rows[K].warm)} steps` : "none"}`).join("; ") + ".";

  // The sentence of section 5 and the item of the summary lean on the latest hand-over whose interval does not overlap
  // the full method's: still slower there means the denoiser keeps saving steps late in the run.
  const anchor = ks.filter((K) => K > 0 && isNum(med(K)) && med(K) > full.cell.median && apart(off.rows[K].cell, full.cell)).pop();
  if (anchor !== undefined) {
    const before = full.cell.median - anchor;
    const when = Math.abs(before - 100) <= 30 ? ", about a hundred steps before the finish," : before > 0 ? `, ${int(before)} steps before the finish,` : "";
    const sentence = `Taken out ${anchor === ks[ks.length - 1] ? "as late as" : "after"} step ${int(anchor)}${when} it still leaves a run of ${int(med(anchor))} steps instead of ${int(full.cell.median)}.`;
    document.getElementById("off-sentence").textContent = sentence;
    const tldr = document.getElementById("tldr-off");
    tldr.textContent = sentence.replace(/^Taken out/, "Taken out of the loop").replace(/\.$/, " ");
    const link = make("a", null, "Figure 8");
    link.href = "#figure-off";
    tldr.append("(", link, ").");
    document.getElementById("conclusion-off").textContent = ", and it keeps saving steps late in the run, as part of the optimizer rather than as a source of starting points";
  } else {
    document.getElementById("off-sentence").textContent = "Figure 8 shows the steps to 66% for each step at which the denoiser goes out.";
  }
}

// Figure 9: what the 300M denoiser makes of a random network. The 16 first-layer filters (3×3 pixels, three colour
// channels) of one network in four states, one colour scale: grey is zero, each channel 0.5 + 0.5·w/scale.
function figureGuess() {
  const g = (get("pictures.guess") || {})["300M"];
  const box = document.getElementById("guess-strip");
  if (!g) { box.appendChild(pendingChip()); return; }
  const levels = get("pictures.levels");
  const li = levels.indexOf(0.4);
  const decode = (packed) => Int8Array.from(atob(packed.int8), (ch) => ch.charCodeAt(0) << 24 >> 24);
  // one network (index 0, exploration seed 3001): a block of 16 filters, 4 × 4
  const block = (packed, offset, title, note) => {
    const values = decode(packed);
    const cell = make("div", "guess-block");
    const canvas = make("canvas", "guess-filters");
    canvas.width = canvas.height = 4 * 3 + 3;  // 4 filters of 3 pixels with a 1-pixel gap
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(canvas.width, canvas.height);
    for (let f = 0; f < 16; f++) {
      const [fx, fy] = [(f % 4) * 4, Math.floor(f / 4) * 4];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
        const k = 4 * ((fy + r) * canvas.width + fx + c);
        for (let ch = 0; ch < 3; ch++) image.data[k + ch] = Math.round(255 * (0.5 + 0.5 * values[offset + ((f * 3 + ch) * 3 + r) * 3 + c] / 127));
        image.data[k + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    cell.append(canvas, make("div", "guess-title", title), make("div", "guess-note", note));
    return cell;
  };
  const per = 16 * 27;  // weights of the 16 filters of one network
  const pct = (v) => `test accuracy ${v.toFixed(1)}%`;
  const arrow = () => make("div", "guess-arrow", "→");
  box.append(
    block(g.start, 0, "random start", pct(g.accuracy[0][0])), arrow(),
    block(g.estimate, li * per, "the denoiser's first guess", pct(g.accuracy[0][li])), arrow(),
    block(g.after_3000_steps, 0, "after 3,000 steps through the denoiser", pct(g.accuracy_after_3000_steps[0])), arrow(),
    block(g.mean_zoo_network, 0, "average zoo network", ""));
}

// Figure 7: a fixed budget of steps. Both methods decay their step by a cosine to zero over the budget; for each budget
// the best of five step sizes (16 exploration runs, mean test accuracy at the end), the other step sizes faint.
function figureBudget() {
  // The 50 reporting runs: a cosine decay of the step to zero over the budget, the accuracy at the end of the run, one
  // step size per method (chosen on the exploration runs). Whiskers: ±2 standard errors over the runs. A dotted line
  // from each of our points runs to twice its budget, where the baseline's point lies under it.
  const b = get("results.budget");
  const box = document.getElementById("budget-plot");
  if (!b || !b.reporting) { box.appendChild(pendingChip()); return; }
  const r = b.reporting;
  const methods = [["ours", "ours_300_adam", "Through the denoiser"], ["bar", "bar", "Tuned latent Adam"]];
  const band = (values, errors, sign) => values.map((v, k) => v + sign * 2 * errors[k]);
  const series = methods.map(([key, style, name]) => ({ id: key, label: name, color: STYLE[style].color, kind: "points", join: true, visible: true,
    x: r.budgets[key], y: r.accuracy[key], width: 2.5, textColor: STYLE[style].text,
    lo: band(r.accuracy[key], r.error[key], -1), hi: band(r.accuracy[key], r.error[key], 1),
    // ours above its last point; the baseline under its first point, below its rising line
    tag: key === "ours" ? { at: r.budgets.ours[r.budgets.ours.length - 1], dx: -6, dy: -22, anchor: "end", text: name }
      : { at: r.budgets.bar[0], dx: 4, dy: 30, anchor: "start", text: name } }));
  const spec = { aria: "Test accuracy at the end of runs of a fixed number of steps, with a cosine decay of the step", height: 300, narrowHeight: 260,
    x: { type: "linear", domain: [450, 3150], ticks: r.budgets.bar, narrowTicks: [600, 1200, 1800, 2400, 3000], label: "budget: steps in the run", tipLabel: "budget", format: int },
    y: { domain: [40, 72], label: "test accuracy at the end, %", format: (v) => `${v}` }, series,
    annotate: (svg, xs, ys) => {
      for (const c of r.twice) {
        el("line", { x1: xs(c.ours_steps), x2: xs(c.bar_steps), y1: ys(c.ours), y2: ys(c.ours), stroke: "var(--ink-3)", "stroke-width": 1, "stroke-dasharray": "2 3" }, svg);
      }
    } };
  lineChart(box, spec);
  // Appendix B: which steps were tried on the exploration runs and which won, in words (every number is in the repository)
  const tried = ([m, , name]) => {
    const on = b.budgets.filter((_, k) => b.best_step[m][k] !== null);
    const best = [...new Set(on.map((T) => b.best_step[m][b.budgets.indexOf(T)]))];
    return `${name.toLowerCase().replace("tuned latent adam", "tuned latent Adam")} tried ${b.steps[m].join(", ")} at budgets ${int(on[0])} to ${int(on[on.length - 1])}, ` +
      (best.length === 1 ? `and ${best[0]} was the best at every one of them` : `and the best was ${best.join(" or ")}`);
  };
  document.getElementById("budget-grid").textContent = `On seeds ${b.seeds}, with the cosine decay of the step, ${methods.map(tried).join("; ")}. ` +
    "These are the steps of Figure 7. " + (b.constant.ours.step === b.constant.bar.step
      ? `A constant step of ${b.constant.ours.step} was also run for both methods.`
      : `A constant step was also run: ${b.constant.ours.step} through the denoiser, ${b.constant.bar.step} for tuned latent Adam.`);
}

// Figure 10: take it apart. Every control on one axis, grouped by the model it ran on, with the full method and the
// baseline on the same runs, and a band for the noise of a median of 16 runs, estimated from the 50 reporting runs.
// The relabelling row is left out of the figure (see its caption): it could not have failed.
function figureParts() {
  // Every row: the 50 reporting runs of CIFAR-10, the median steps to 66% and its 95% interval over runs. The two
  // vertical lines are the same in both groups: tuned latent Adam and the full method through the 300M denoiser.
  const P = get("results.parts");
  const R = P.rows;
  // The verdict of a "denoiser on step 0 only" row, from its numbers against tuned latent Adam on the same runs.
  const keeps = (r, full) => Math.round(100 * (R.bar.median - r.median) / (R.bar.median - full.median));
  function startVerdict(r, full) {
    if (!isNum(r.median) || r.median >= R.bar.median) return "No faster than tuned latent Adam from a random start: the lead does not come from the starting point.";
    return `It keeps ${keeps(r, full)}% of the lead of the full method.`;
  }
  // after the first guess: tuned latent Adam itself when the run has the shell return (P.start_300_shell)
  const after300 = P.start_300_shell ? "then tuned latent Adam" : "then latent Adam, no shell return";
  const ROWS = [
    { header: "300M denoiser", group: "300M" },
    { id: "full_300", label: "Through the denoiser (full)", color: C.ours, sub: "the denoiser at every step",
      what: "Nothing removed: the method of the post, Adam step 0.075 through the 300M denoiser." },
    { id: "start_300", label: "Denoiser on step 0 only", sub: after300, strong: true,
      what: "The denoiser's first guess is the starting point; after that the denoiser is removed and " +
        (P.start_300_shell ? "tuned latent Adam runs, with its return to the shell for the first 1,500 steps." : "latent Adam runs with step 0.05, without the return to the shell that tuned latent Adam uses."),
      verdict: startVerdict(R.start_300, R.full_300) },
    { id: "frozen_300", label: "Gradient through the denoiser fixed at step 0", sub: "the guess is still recomputed every step",
      what: "The denoiser's guess is recomputed at the current point on every step, but the gradient goes back through the denoiser as it responded at the starting point.",
      verdict: "Slower than the full method: the gradient through the denoiser at the current point is needed all the way." },
    { id: "no_path_300", label: "No gradient through the denoiser", sub: "the step follows the network's own gradient",
      what: "The loss is still evaluated at the denoiser's guess, but the step follows the network's own gradient instead of the gradient sent back through the denoiser.",
      verdict: "Slower than the full method: the gradient sent back through the denoiser matters." },
    { id: "relabel_300", label: "CIFAR-10 labels shifted", sub: "label c becomes (c − 3) mod 10",
      what: "Every CIFAR-10 label c replaced by (c − 3) mod 10, the same in every run.",
      verdict: `${int(R.relabel_300.median)} steps against ${int(R.full_300.median)}: the denoiser does not rely on which output means which class.` },
    { header: "30M denoiser, the same checks", group: "30M" },
    { id: "full_30", label: "Through the denoiser (full)", color: C.m30, sub: "the denoiser at every step",
      what: "The same method through the 30M denoiser, Adam step 0.075." },
    { id: "start_30", label: "Denoiser on step 0 only", sub: "then latent Adam, no shell return", strong: true,
      what: "The 30M denoiser's first guess as the starting point, then latent Adam with step 0.05, without the return to the shell.",
      verdict: startVerdict(R.start_30, R.full_30) },
    { id: "frozen_30", label: "Gradient through the denoiser fixed at step 0", sub: "the guess is still recomputed every step",
      what: "As above, with the 30M denoiser.", verdict: "The same picture as with the 300M model." },
    { id: "no_path_30", label: "No gradient through the denoiser", sub: "the step follows the network's own gradient",
      what: "As above, with the 30M denoiser.", verdict: "The same picture as with the 300M model." },
  ];
  // The first guess in the text of section 5, from the 300M row.
  const r0 = R.start_300;
  document.getElementById("start-sentence").textContent = "Start latent Adam from the denoiser's first guess, and it " +
    (!isNum(r0.median) || r0.median >= R.bar.median ? "ends up no faster than tuned latent Adam from a random start."
      : `keeps only ${keeps(r0, R.full_300)}% of the lead.`);
  const endText = (r) => (isNum(r.median) ? int(r.median) : `${r.reached} of ${r.runs} reach it`);
  let chosen = "frozen_300";
  const [bar, full] = [R.bar, R.full_300];
  const spec = { aria: "Steps to the target with one part of the method changed, 50 runs per row",
    x: { label: "steps to 66% test accuracy (median of 50 runs, 95% interval)", domain: [600, 3000] },
    vlines: [{ x: full.median, color: C.ours, textColor: TEXT.ours, label: `through the denoiser, 300M: ${int(full.median)}` },
      { x: bar.median, color: C.bar, textColor: TEXT.bar, label: `tuned latent Adam: ${int(bar.median)}` }],
    bands: [{ x0: full.interval[0], x1: full.interval[1], color: C.ours }, { x0: bar.interval[0], x1: bar.interval[1], color: C.bar }],
    onSelect: (id) => { chosen = id; spec.selected = id; chart.redraw(); details(); } };
  spec.selected = chosen;
  let group = null;
  spec.rows = ROWS.map((row) => {
    if (row.header) { group = row.group; return { header: row.header, group }; }
    const r = R[row.id];
    return { id: row.id, group, label: row.label, sub: row.sub, strong: row.strong, color: row.color || "var(--ink)", value: r.median,
      lo: r.interval[0], hi: r.interval[1], end: endText(r), missing: endText(r) };
  });
  const chart = dotChart(document.getElementById("parts-plot"), spec);
  const details = () => {
    const row = ROWS.find((x) => x.id === chosen);
    const r = R[chosen];
    document.getElementById("parts-what").textContent = `${row.label}${chosen.endsWith("_30") ? " (30M)" : " (300M)"}. ${row.what}`;
    document.getElementById("parts-verdict").textContent = row.verdict || "";
    const interval = r.interval[1] === null ? `at least ${int(r.interval[0])}` : `${int(r.interval[0])}–${int(r.interval[1])}`;
    readout(document.getElementById("parts-readout"), null, [
      ["Steps to 66%, median of the runs", isNum(r.median) ? int(r.median) : "not reached by half of the runs"],
      ["95% interval of the median", interval],
      ["Runs reaching 66% within 3,000 steps", `${r.reached} of ${r.runs}`],
    ]);
  };
  details();
  // Links in the text select a row: data-parts="<row id>".
  for (const a of document.querySelectorAll("a[data-parts]")) a.addEventListener("click", () => spec.onSelect(a.dataset.parts));

  // The table of Appendix B: the checks that exist only on the 16 exploration runs, each with the reference measured
  // on the same 16 runs, and the earlier first-guess runs without the return to the shell.
  const refs = get("controls.references");
  const cell = (steps, reached, runs) => (isNum(steps) ? int(steps) : "not reached") + (reached < runs ? ` (${reached} of ${runs})` : "");
  const pre = get("results.pretrained_start");
  // four short columns, so that the table fits the text column: check (model), runs, steps, reference on the same runs
  const REF = { full_300: "through the denoiser, 300M", full_30: "through the denoiser, 30M", plain_300: "fixed-length step, 300M",
    bar: "tuned latent Adam", adam_005: "same Adam step, no denoiser", blind_fn_30: "30M with the task-loss term" };
  const rows = [
    // older first-guess runs of the 300M model (latent Adam without the return to the shell)
    ...[["start_300_noshell", "0.05"], ["start_300_075", "0.075"]].filter(([id]) => R[id]).map(([id, step]) =>
      [`Step 0 only, then latent Adam ${step} without the shell return (300M)`, "50", cell(R[id].median, R[id].reached, R[id].runs), `${int(bar.median)}, tuned latent Adam`]),
    ...["four_batches", "blind_mse", "rule_alone", "linear", "pretrained"].map((id) => {
      const p = get(`part.${id}`), ref = refs[p.reference];
      return [`${p.button} (${p.model})`, "16", cell(p.steps[1], p.reached[1], 16), `${cell(ref.steps[1], ref.reached[1], 16)}, ${REF[p.reference] || ref.label}`];
    }),
    [`Pretrained network, then tuned latent Adam, best of ${pre.cells} settings`, "16", int(pre.best_steps), `${int(refs.bar.steps[1])}, tuned latent Adam`],
  ];
  fillTable(document.getElementById("parts-table"), ["Check", "Runs", "Steps to 66%", "Reference, same runs"], rows);
}

// ?preview: only the title and the chart of Figure 1, for the link-preview image (render_check.py --preview saves it).
if (location.search.includes("preview")) document.body.classList.add("preview");
derive();
fillNumbers(document);
header();
themeToggle();
populationTable();
// Blocks that wait for data not measured yet stay hidden until their data file is there.
for (const node of document.querySelectorAll("[data-needs]")) node.hidden = get(node.dataset.needs) === undefined;
// A table cut off on the right gets a shadow at its right edge, and on a narrow screen a short line above it.
function tableHints() {
  const update = () => {
    for (const wrap of document.querySelectorAll(".table-wrap")) {
      const more = wrap.scrollWidth - wrap.clientWidth - wrap.scrollLeft > 2;
      wrap.classList.toggle("more-right", more);
      wrap.classList.toggle("scrolls", wrap.scrollWidth > wrap.clientWidth + 2);
    }
  };
  for (const wrap of document.querySelectorAll(".table-wrap")) wrap.addEventListener("scroll", update, { passive: true });
  for (const d of document.querySelectorAll("details")) d.addEventListener("toggle", update);
  window.addEventListener("resize", update);
  document.addEventListener("click", () => requestAnimationFrame(update));
  update();
}

// Links to the code repository, only when data/meta.json names it (links.code): a sentence at the end of section 6
// and, in Appendix B, the programs of the repository (release/repo/src) with links to their files.
function codeLinks() {
  const code = get("meta.links.code"), models = get("meta.links.models");
  if (models) {  // the weights of both denoisers, in the paragraph on the denoisers of Appendix B
    const a = make("a", null, models);
    a.href = models;
    document.getElementById("models-link").append(" The weights of both denoisers: ", a, ".");
  }
  if (!code) return;
  const base = code.replace(/\/+$/, "");
  const link = (path, label) => { const a = make("a", null, label); a.href = `${base}/blob/main/${path}`; return a; };
  const program = (name) => { const a = link(`src/${name}.py`, ""); a.appendChild(make("code", null, `${name}.py`)); return a; };
  const end = document.getElementById("code-sentence");
  const home = make("a", null, base);
  home.href = base;
  end.append("Code and every number of this post: ", home);
  if (models) {
    const m = make("a", null, models);
    m.href = models;
    end.append("; the two denoisers: ", m);
  }
  end.append(".");
  end.hidden = false;
  const box = document.getElementById("code-programs");
  box.append(make("strong", null, "In the code repository."), " The runs of our method come from ", program("through_denoiser"),
    ", those of tuned latent Adam from ", program("latent_adam"), ", the zoo from ", program("make_zoo"), " and the 300M denoiser from ",
    program("train_node"), "; the tables of the post are recomputed from the shipped curves by ", program("make_post_data"), " and ",
    program("protocol_tables"), ". How to reproduce: ", link("docs/REPRODUCE.md", "docs/REPRODUCE.md"), "; all numbers: ",
    link("docs/NUMBERS.md", "docs/NUMBERS.md"), ".");
  box.hidden = false;
}

// Formulas: KaTeX from vendor/katex draws \( \) and \[ \] once the numbers of <x-n> are filled in (fillNumbers above),
// so no formula ever holds an unfilled number.
function formulas() {
  renderMathInElement(document.body, { throwOnError: false,
    delimiters: [{ left: "\\[", right: "\\]", display: true }, { left: "\\(", right: "\\)", display: false }] });
  // punctuation right after an inline formula stays on its line: the formula and the mark go into one unbroken span
  for (const katex of document.querySelectorAll(".katex:not(.katex-display .katex)")) {
    const math = katex.parentElement;  // auto-render wraps every formula in a span of its own
    const next = math.nextSibling;
    const mark = next && next.nodeType === Node.TEXT_NODE && next.textContent.match(/^[,.;:)]+/);
    if (!mark) continue;
    next.textContent = next.textContent.slice(mark[0].length);
    const span = make("span", "math-nowrap");
    math.replaceWith(span);
    span.append(math, mark[0]);
  }
}

for (const part of [formulas, codeLinks, sideNotes, sideContents, figureRace, figureZoo, figureToy, figureLevels, figureFinish, figureOther, figureBudget, figureOff, figureGuess, figureParts, tableHints]) {
  try { part(); } catch (error) { console.error(part.name, error); }  // one broken figure must not hide the rest
}
