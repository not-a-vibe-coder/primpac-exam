import { parseQuestions, serialize, flagIssues, LETTERS } from "./parser.js";
import { parseTheory, serializeTheory, flagTheory, partLabels, totalMarks } from "./theory.js";

const $ = (id) => document.getElementById(id);
const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};

const SAMPLE = `SECTION A: OBJECTIVES
Answer all questions.

1. What is the capital of Nigeria?
A. Lagos
B. Abuja
C. Kano
D. Port Harcourt
Ans: B

2. Which of these numbers is a prime number?
A) 4   B) 9   C) 7   D) 12

3. The plural of "child" is ______.
(a) childs
(b) childes
(c) children
(d) childrens

4. Plants make their food through a process called
A. respiration
B. photosynthesis
C. digestion
D. evaporation

5. How many sides does a hexagon have?
A. 5  B. 6  C. 7  D. 8`;

const THEORY_SAMPLE = `SECTION B: THEORY
Answer any THREE questions.

1. (a) What is good posture? (2 marks)
(b) State three benefits of good posture. [3 marks]
(c) Mention two causes of bad posture. [2 marks]

2. Explain the term human trafficking and list four ways of preventing it. [7 marks]

3. Write short notes on the following:
(i) Football
(ii) Athletics
(iii) Handball

4. (a) Define a prime number. [1 mark]
(b) List all the prime numbers between 1 and 20. [3 marks]
   (i) Which of them is even? [1 mark]
   (ii) Which is the largest? [1 mark]
(c) Show that 21 is not a prime number. [1 mark]`;

// Everything that differs between the two kinds of paper.
const MODES = {
  obj: {
    textKey: "pq.text",
    secKey: "pq.seconds",
    times: [
      [20, "20"],
      [30, "30"],
      [40, "40"],
      [60, "60"],
    ],
    defaultSec: 40,
    timerLabel: "Seconds per question",
    title: "Paste the paper.<br /><em>Let the board run it.</em>",
    lede: "Objective questions. Each one goes up in big type for the whole class, with a countdown, then moves on by itself.",
    inputLabel: "Objective questions",
    hint: "Paste straight from Word, PDF or WhatsApp. Numbers are optional, options can sit on one line, and “Ans: B” lines are hidden. Press <b>Tidy up</b> to rewrite it all neatly numbered.",
    placeholder: `1. What is the capital of Nigeria?
A. Lagos
B. Abuja
C. Kano
D. Ibadan

2. Which of these is a prime number?
A) 4   B) 9   C) 7   D) 12`,
    brand: "Primpac · Objectives",
    end: "End of objectives",
    sample: SAMPLE,
  },
  theory: {
    textKey: "pq.theory",
    secKey: "pq.theorySeconds",
    times: [
      [120, "2 min"],
      [300, "5 min"],
      [600, "10 min"],
      [0, "Off"],
    ],
    defaultSec: 300,
    timerLabel: "Time per question",
    title: "Theory questions.<br /><em>Big, clear, one at a time.</em>",
    lede: "Each question goes up with its parts (a), (b), (c) and the marks. Give each one a few minutes, or turn the timer off and move on yourself.",
    inputLabel: "Theory questions",
    hint: "Paste the theory section as it is. Parts like (a) (b) or (i) (ii) are picked up, and “[5 marks]” or “(2mks)” shows beside them. Lines above question 1, like “Answer any three”, open the display.",
    placeholder: `Answer any THREE questions.

1. (a) What is good posture? [2 marks]
(b) State three benefits of good posture. [3 marks]

2. Explain the term human trafficking. [5 marks]`,
    brand: "Primpac · Theory",
    end: "End of theory",
    sample: THEORY_SAMPLE,
  },
};

// ---------------- Setup ----------------
const input = $("input");
const countEl = $("count");
const preview = $("preview");
const skippedEl = $("skipped");
const issuesChip = $("issuesChip");
const okChip = $("okChip");
const displayBtn = $("displayBtn");
const tidyBtn = $("tidyBtn");
const undoBtn = $("undoBtn");
const chips = $("chips");
const soundToggle = $("soundToggle");

let mode = store.get("pq.mode") === "theory" ? "theory" : "obj";
let questions = []; // objective
let theory = []; // theory
let intro = ""; // instructions above theory question 1
let skipped = [];
let beforeTidy = null;
let seconds = 40;
soundToggle.checked = store.get("pq.sound") !== "off";

const M = () => MODES[mode];
const list = () => (mode === "obj" ? questions : theory);

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}
const marksText = (m) => (m == null ? "" : `${m} mark${m === 1 ? "" : "s"}`);

function setText(text) {
  input.value = text;
  store.set(M().textKey, text);
}

// Text box → questions.
function parseInput() {
  if (mode === "obj") {
    const parsed = parseQuestions(input.value);
    questions = parsed.questions;
    skipped = parsed.skipped;
  } else {
    const parsed = parseTheory(input.value);
    theory = parsed.questions;
    intro = parsed.intro;
    skipped = [];
  }
  renderCards();
}

function serializeCurrent() {
  return mode === "obj" ? serialize(questions) : serializeTheory(theory, intro);
}

// Questions → text box (after a card edit). The cards stay as they are.
function syncFromCards({ rerender = false } = {}) {
  if (mode === "obj") {
    for (const q of questions) {
      q.options.forEach((o, j) => (o.letter = LETTERS[j]));
      q.guessed = false;
    }
    flagIssues(questions);
  } else {
    flagTheory(theory);
  }
  setText(serializeCurrent());
  beforeTidy = null;
  undoBtn.hidden = true;
  if (rerender) renderCards();
  else renderStatus();
}

const cardTop = (i, n) => `<div class="pcard-top">
      <span class="pcard-n">${String(i + 1).padStart(2, "0")}</span>
      <div class="pcard-actions">
        <button type="button" class="mini" data-act="up" aria-label="Move up" ${i === 0 ? "disabled" : ""}>↑</button>
        <button type="button" class="mini" data-act="down" aria-label="Move down" ${i === n - 1 ? "disabled" : ""}>↓</button>
        <button type="button" class="mini" data-act="del" aria-label="Delete question">Delete</button>
      </div>
    </div>`;
const issuesList = (q) => `<ul class="pcard-issues">${q.issues.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;

function cardHTML(q, i) {
  const opts = q.options
    .map(
      (o, j) => `<li>
        <b>${LETTERS[j]}</b>
        <span class="edit" contenteditable="plaintext-only" spellcheck="false" data-field="o" data-j="${j}">${esc(o.text)}</span>
        ${q.options.length > 2 ? `<button type="button" class="mini" data-act="delopt" data-j="${j}" aria-label="Remove option ${LETTERS[j]}">×</button>` : ""}
      </li>`,
    )
    .join("");
  return `<li class="pcard${q.issues.length ? " flagged" : ""}" data-i="${i}">
    ${cardTop(i, questions.length)}
    <div class="pcard-q edit" contenteditable="plaintext-only" spellcheck="false" data-field="q" data-placeholder="Type the question…">${esc(q.text)}</div>
    <ol class="pcard-o">${opts}</ol>
    ${q.options.length < 5 ? `<button type="button" class="add-opt" data-act="addopt">+ option</button>` : ""}
    ${issuesList(q)}
  </li>`;
}

const marksInput = (field, value, j) =>
  `<label class="marks-in" title="Marks"><input type="number" min="0" max="100" inputmode="numeric" data-field="${field}"${
    j == null ? "" : ` data-j="${j}"`
  } value="${value ?? ""}" placeholder="–" aria-label="Marks" /><span>mk</span></label>`;

function theoryCardHTML(q, i) {
  const labels = partLabels(q.parts, q.roman);
  const parts = q.parts
    .map(
      (p, j) => `<li class="${p.level === 2 ? "sub" : ""}">
        <b>${labels[j]}</b>
        <span class="edit" contenteditable="plaintext-only" spellcheck="false" data-field="p" data-j="${j}">${esc(p.text)}</span>
        ${marksInput("pm", p.marks, j)}
        <span class="part-acts">
          ${
            j > 0 && !q.roman
              ? `<button type="button" class="mini" data-act="indent" data-j="${j}" aria-label="${p.level === 2 ? "Make it a lettered part" : "Make it a sub-part"}" title="${p.level === 2 ? "Make it (a), (b)…" : "Make it (i), (ii)…"}">${p.level === 2 ? "←" : "→"}</button>`
              : ""
          }
          <button type="button" class="mini" data-act="delpart" data-j="${j}" aria-label="Remove part ${labels[j]}">×</button>
        </span>
      </li>`,
    )
    .join("");
  const total = totalMarks(q);
  return `<li class="pcard tcard${q.issues.length ? " flagged" : ""}" data-i="${i}">
    ${cardTop(i, theory.length)}
    <div class="tcard-q">
      <div class="pcard-q edit" contenteditable="plaintext-only" spellcheck="false" data-field="q" data-placeholder="${q.parts.length ? "Question (optional when it has parts)" : "Type the question…"}">${esc(q.text)}</div>
      ${marksInput("qm", q.marks)}
    </div>
    ${parts ? `<ol class="pcard-o tparts">${parts}</ol>` : ""}
    <div class="tcard-foot">
      <button type="button" class="add-opt" data-act="addpart">+ part</button>
      ${total != null ? `<span class="mono small tcard-total">${marksText(total)}</span>` : ""}
    </div>
    ${issuesList(q)}
  </li>`;
}

function introCardHTML() {
  return `<li class="pcard intro-card" data-intro>
    <div class="pcard-top"><span class="pcard-n">Shown first</span>
      <div class="pcard-actions"><button type="button" class="mini" data-act="delintro">Remove</button></div>
    </div>
    <div class="edit intro-text" contenteditable="plaintext-only" spellcheck="false" data-field="intro" data-placeholder="Instructions">${esc(intro)}</div>
  </li>`;
}

function renderCards() {
  preview.classList.toggle("theory", mode === "theory");
  preview.innerHTML =
    mode === "obj"
      ? questions.map(cardHTML).join("")
      : (intro ? introCardHTML() : "") + theory.map(theoryCardHTML).join("");
  renderStatus();
}

function renderStatus() {
  const qs = list();
  countEl.textContent = qs.length;
  displayBtn.disabled = qs.length === 0;
  tidyBtn.disabled = qs.length === 0;
  $("addQBtn").hidden = qs.length === 0;

  const flagged = qs.filter((q) => q.issues.length).length;
  issuesChip.hidden = flagged === 0;
  issuesChip.textContent = `${flagged} need${flagged === 1 ? "s" : ""} a look →`;
  okChip.hidden = flagged > 0 || qs.length === 0;

  // Update each card's flag, issue list and total in place, so typing doesn't lose the caret.
  for (const card of preview.children) {
    const q = qs[Number(card.dataset.i)];
    if (!card.dataset.i || !q) continue;
    card.classList.toggle("flagged", q.issues.length > 0);
    card.querySelector(".pcard-issues").innerHTML = q.issues.map((t) => `<li>${esc(t)}</li>`).join("");
    const foot = card.querySelector(".tcard-foot");
    if (foot) {
      const total = totalMarks(q);
      foot.querySelector(".tcard-total")?.remove();
      if (total != null)
        foot.insertAdjacentHTML("beforeend", `<span class="mono small tcard-total">${marksText(total)}</span>`);
    }
  }

  const all = mode === "theory" ? theory.reduce((n, q) => n + (totalMarks(q) ?? 0), 0) : 0;
  $("countMarks").hidden = !all;
  $("countMarks").textContent = `${all} marks in all`;

  const n = skipped.length;
  skippedEl.hidden = n === 0;
  skippedEl.textContent = `Left out ${n} line${n === 1 ? "" : "s"} with no options: ${skipped
    .map((b) => `“${b.text.slice(0, 28)}${b.text.length > 28 ? "…" : ""}”`)
    .join(", ")}`;
  skippedEl.title = skipped.map((b) => b.text).join("\n");
}

preview.addEventListener("input", (e) => {
  const el = e.target.closest(".edit, input[data-field]");
  if (!el) return;
  const field = el.dataset.field;
  if (field === "intro") {
    intro = el.textContent.trim();
    return syncFromCards();
  }
  const q = list()[Number(el.closest(".pcard").dataset.i)];
  if (!q) return;
  if (field === "qm" || field === "pm") {
    const n = Math.round(Number(el.value));
    const v = el.value.trim() === "" || !Number.isFinite(n) ? null : Math.max(0, n);
    if (field === "qm") q.marks = v;
    else q.parts[Number(el.dataset.j)].marks = v;
    return syncFromCards();
  }
  const text = el.textContent.replace(/\s+/g, " ").trim();
  if (field === "q") q.text = text;
  else if (field === "p") q.parts[Number(el.dataset.j)].text = text;
  else q.options[Number(el.dataset.j)].text = text;
  syncFromCards();
});

preview.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.closest(".edit") && !e.target.closest(".intro-text")) {
    e.preventDefault();
    e.target.blur();
  }
});

preview.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const act = btn.dataset.act;
  if (act === "delintro") {
    intro = "";
    return syncFromCards({ rerender: true });
  }
  const qs = list();
  const i = Number(btn.closest(".pcard").dataset.i);
  const q = qs[i];
  const j = Number(btn.dataset.j);
  if (act === "up" && i > 0) [qs[i - 1], qs[i]] = [q, qs[i - 1]];
  else if (act === "down" && i < qs.length - 1) [qs[i + 1], qs[i]] = [q, qs[i + 1]];
  else if (act === "del") qs.splice(i, 1);
  else if (act === "addopt") q.options.push({ letter: "", text: "" });
  else if (act === "delopt") q.options.splice(j, 1);
  else if (act === "addpart") q.parts.push({ level: 1, text: "", marks: null });
  else if (act === "delpart") {
    q.parts.splice(j, 1);
    if (q.parts[0]) q.parts[0].level = 1; // a sub-part can't come first
    if (!q.parts.length) q.roman = false;
  } else if (act === "indent") q.parts[j].level = q.parts[j].level === 2 ? 1 : 2;
  syncFromCards({ rerender: true });

  const to = act === "up" ? i - 1 : act === "down" ? i + 1 : i;
  const card = preview.querySelector(`.pcard[data-i="${to}"]`);
  if (act === "addopt") card?.querySelector(".pcard-o li:last-child .edit")?.focus();
  else if (act === "addpart") card?.querySelector(".tparts li:last-child .edit")?.focus();
  else if (act === "up" || act === "down") card?.querySelector(`[data-act="${act}"]`)?.focus();
});

$("addQBtn").addEventListener("click", () => {
  if (mode === "obj")
    questions.push({ text: "", options: LETTERS.slice(0, 4).split("").map(() => ({ letter: "", text: "" })) });
  else theory.push({ text: "", marks: null, parts: [] });
  syncFromCards({ rerender: true });
  preview.lastElementChild?.querySelector(".pcard-q")?.focus();
});

issuesChip.addEventListener("click", () => {
  const card = preview.querySelector(".pcard.flagged");
  card?.scrollIntoView({ behavior: "smooth", block: "center" });
  card?.classList.remove("pulse");
  void card?.offsetWidth;
  card?.classList.add("pulse");
});

tidyBtn.addEventListener("click", () => {
  beforeTidy = input.value;
  setText(serializeCurrent());
  parseInput();
  undoBtn.hidden = false;
});
undoBtn.addEventListener("click", () => {
  if (beforeTidy == null) return;
  setText(beforeTidy);
  beforeTidy = null;
  undoBtn.hidden = true;
  parseInput();
});

function renderChips() {
  chips.innerHTML = M()
    .times.map(([s, label]) => `<button type="button" role="radio" data-sec="${s}">${label}</button>`)
    .join("");
}
function setSeconds(s) {
  seconds = s;
  store.set(M().secKey, String(s));
  for (const b of chips.querySelectorAll("button")) {
    b.setAttribute("aria-checked", String(Number(b.dataset.sec) === s));
  }
}

function setMode(m) {
  mode = m;
  store.set("pq.mode", m);
  const cfg = M();
  for (const b of $("modeSwitch").querySelectorAll("button"))
    b.setAttribute("aria-checked", String(b.dataset.mode === m));
  $("heroTitle").innerHTML = cfg.title;
  $("heroLede").textContent = cfg.lede;
  $("inputLabel").textContent = cfg.inputLabel;
  $("hint").innerHTML = cfg.hint;
  $("timerLabel").textContent = cfg.timerLabel;
  input.placeholder = cfg.placeholder;
  renderChips();
  const saved = store.get(cfg.secKey);
  const s = saved == null ? cfg.defaultSec : Number(saved);
  setSeconds(cfg.times.some(([t]) => t === s) ? s : cfg.defaultSec);
  input.value = store.get(cfg.textKey) ?? "";
  beforeTidy = null;
  undoBtn.hidden = true;
  parseInput();
}

$("modeSwitch").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-mode]");
  if (b && b.dataset.mode !== mode) setMode(b.dataset.mode);
});

input.addEventListener("input", () => {
  store.set(M().textKey, input.value);
  beforeTidy = null;
  undoBtn.hidden = true;
  parseInput();
});
$("sampleBtn").addEventListener("click", () => {
  setText(M().sample);
  parseInput();
});
$("clearBtn").addEventListener("click", () => {
  setText("");
  parseInput();
  input.focus();
});
chips.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-sec]");
  if (b) setSeconds(Number(b.dataset.sec));
});
soundToggle.addEventListener("change", () => store.set("pq.sound", soundToggle.checked ? "on" : "off"));
displayBtn.addEventListener("click", () => startShow());

setMode(mode);

// ---------------- Stage ----------------
const stage = $("stage");
const slide = $("slide");
const qEl = $("question");
const optsEl = $("options");
const partsEl = $("parts");
const marksEl = $("slideMarks");
const finish = $("finish");
const clock = $("clock");
const clockNum = $("clockNum");
const clockFill = $("clockFill");
const barFill = $("barFill");
const pauseLabel = $("pauseLabel");
const pausedBadge = $("pausedBadge");
const RING = 2 * Math.PI * 52;

// What the stage runs, taken when Display is pressed: { kind: "obj" | "theory" | "intro", q?, text? }
let slides = [];
let count = 0; // questions only; the instructions slide doesn't count
let showSeconds = 40; // 0 = no timer
let idx = 0;
let remaining = 0; // ms
let lastTick = 0;
let paused = false;
let running = false;
let raf = 0;
let audio = null;

const timed = () => showSeconds > 0 && slides[idx]?.kind !== "intro";

function chime() {
  if (!soundToggle.checked) return;
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime;
    [880, 1320].forEach((f, i) => {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.18, t + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.5);
      o.connect(g).connect(audio.destination);
      o.start(t + i * 0.12);
      o.stop(t + i * 0.12 + 0.55);
    });
  } catch {}
}

// Shrink the slide's scale until everything fits the screen.
function fit() {
  let s = 1;
  slide.style.setProperty("--s", s);
  while (slide.scrollHeight > slide.clientHeight + 1 && s > 0.3) {
    s -= 0.04;
    slide.style.setProperty("--s", s.toFixed(2));
  }
}

function render() {
  const sl = slides[idx];
  const isIntro = sl.kind === "intro";
  $("qNum").textContent = slides.slice(0, idx + 1).filter((s) => s.kind !== "intro").length;
  $("qTotal").textContent = count;
  $("progressQ").hidden = isIntro;
  $("progressIntro").hidden = !isIntro;
  $("introHint").hidden = !isIntro;
  slide.className = `slide ${sl.kind}`;
  optsEl.hidden = sl.kind !== "obj";
  partsEl.hidden = sl.kind !== "theory";
  marksEl.hidden = true;

  if (sl.kind === "obj") {
    const q = sl.q;
    qEl.hidden = false;
    qEl.textContent = q.text || "…";
    optsEl.className = "options" + (q.options.some((o) => o.text.length > 48) ? " single" : "");
    optsEl.innerHTML = q.options
      .map(
        (o, i) =>
          `<li class="opt" style="animation-delay:${120 + i * 70}ms"><span class="opt-letter">${LETTERS[i]}</span><span class="opt-text">${esc(o.text)}</span></li>`,
      )
      .join("");
  } else if (sl.kind === "theory") {
    const q = sl.q;
    qEl.hidden = !q.text;
    qEl.textContent = q.text;
    const total = totalMarks(q);
    marksEl.hidden = total == null;
    marksEl.textContent = marksText(total);
    const labels = partLabels(q.parts, q.roman);
    partsEl.innerHTML = q.parts
      .map(
        (p, i) =>
          `<li class="part${p.level === 2 ? " sub" : ""}" style="animation-delay:${120 + i * 70}ms"><span class="part-label">${labels[i]}</span><span class="part-text">${esc(p.text)}</span>${
            p.marks != null ? `<span class="part-marks">${marksText(p.marks)}</span>` : ""
          }</li>`,
      )
      .join("");
  } else {
    qEl.hidden = false;
    qEl.textContent = sl.text;
  }
  slide.classList.remove("enter");
  void slide.offsetWidth;
  slide.classList.add("enter");
  fit();
}

const clockText = (ms) => {
  const s = Math.ceil(ms / 1000);
  return showSeconds >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : String(s);
};

function paintTimer() {
  const on = timed() && running;
  clock.hidden = !on;
  barFill.parentElement.style.visibility = on ? "" : "hidden";
  $("pauseBtn").parentElement.hidden = !on;
  pausedBadge.hidden = !(on && paused);
  if (!on) return;
  const total = showSeconds * 1000;
  const frac = Math.max(0, remaining / total);
  clockNum.textContent = clockText(remaining);
  clock.classList.toggle("mmss", showSeconds >= 60);
  clockFill.style.strokeDashoffset = String(RING * (1 - frac));
  barFill.style.transform = `scaleX(${frac})`;
  // The end pulses: the last 5 s of a short timer, the last 30 s of a long one.
  clock.classList.toggle("low", remaining <= (showSeconds >= 60 ? 30000 : 5000) && remaining > 0);
}

function go(i) {
  if (i >= slides.length) return end();
  idx = Math.max(0, i);
  remaining = showSeconds * 1000;
  lastTick = performance.now();
  slide.hidden = false;
  finish.hidden = true;
  render();
  paintTimer();
  chime();
}

function loop(now) {
  if (!running) return;
  if (!paused && timed()) {
    remaining -= now - lastTick;
    if (remaining <= 0) {
      go(idx + 1);
    } else {
      paintTimer();
    }
  }
  lastTick = now;
  raf = requestAnimationFrame(loop);
}

function setPaused(p) {
  paused = p;
  pauseLabel.textContent = p ? "Resume" : "Pause";
  pausedBadge.hidden = !p;
  stage.classList.toggle("is-paused", p);
}

function end() {
  running = false;
  cancelAnimationFrame(raf);
  setPaused(false);
  remaining = 0;
  paintTimer();
  clock.classList.remove("low");
  slide.hidden = true;
  finish.hidden = false;
  $("progressQ").hidden = false;
  $("progressIntro").hidden = true;
  $("finishCount").textContent = count;
  chime();
}

function startShow() {
  if (!list().length) return;
  const cfg = M();
  slides =
    mode === "obj"
      ? questions.map((q) => ({ kind: "obj", q }))
      : [...(intro ? [{ kind: "intro", text: intro }] : []), ...theory.map((q) => ({ kind: "theory", q }))];
  count = list().length;
  showSeconds = seconds;
  $("stageBrand").textContent = cfg.brand;
  $("finishLabel").textContent = cfg.end;
  stage.hidden = false;
  document.body.style.overflow = "hidden";
  stage.requestFullscreen?.().catch(() => {});
  setPaused(false);
  running = true;
  go(0);
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(loop);
  wake();
}

function exitShow() {
  running = false;
  cancelAnimationFrame(raf);
  stage.hidden = true;
  document.body.style.overflow = "";
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

$("prevBtn").addEventListener("click", () => {
  if (!running) {
    running = true;
    raf = requestAnimationFrame(loop);
    return go(slides.length - 1);
  }
  go(idx - 1);
});
$("nextBtn").addEventListener("click", () => running && go(idx + 1));
$("pauseBtn").addEventListener("click", () => setPaused(!paused));
$("exitBtn").addEventListener("click", exitShow);
$("backBtn").addEventListener("click", exitShow);
$("restartBtn").addEventListener("click", startShow);

document.addEventListener("keydown", (e) => {
  if (stage.hidden) return;
  if (e.key === " " || e.key === "p") {
    e.preventDefault();
    if (running && timed()) setPaused(!paused);
    else if (running && e.key === " ") $("nextBtn").click(); // nothing to pause: Space moves on
  } else if (e.key === "ArrowRight") $("nextBtn").click();
  else if (e.key === "ArrowLeft") $("prevBtn").click();
  else if (e.key === "Escape") exitShow();
  wake();
});

// Leaving fullscreen with the browser's own Esc also returns to the editor.
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && !stage.hidden) exitShow();
});

// Hide controls and cursor when the mouse sits still.
let idleTimer = 0;
function wake() {
  stage.classList.remove("idle");
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => stage.classList.add("idle"), 2500);
}
stage.addEventListener("mousemove", wake);
stage.addEventListener("touchstart", wake, { passive: true });
window.addEventListener("resize", () => !stage.hidden && !slide.hidden && fit());
