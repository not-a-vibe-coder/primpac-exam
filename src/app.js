import { parseQuestions, serialize, flagIssues, LETTERS } from "./parser.js";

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

let questions = [];
let skipped = [];
let beforeTidy = null;
let seconds = Number(store.get("pq.seconds")) || 40;
soundToggle.checked = store.get("pq.sound") !== "off";
input.value = store.get("pq.text") ?? "";

function esc(s) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

function setText(text) {
  input.value = text;
  store.set("pq.text", text);
}

// Text box → questions.
function parseInput() {
  const parsed = parseQuestions(input.value);
  questions = parsed.questions;
  skipped = parsed.skipped;
  renderCards();
}

// Questions → text box (after a card edit). The cards stay as they are.
function syncFromCards({ rerender = false } = {}) {
  for (const q of questions) {
    q.options.forEach((o, j) => (o.letter = LETTERS[j]));
    q.guessed = false;
  }
  flagIssues(questions);
  setText(serialize(questions));
  beforeTidy = null;
  undoBtn.hidden = true;
  if (rerender) renderCards();
  else renderStatus();
}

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
    <div class="pcard-top">
      <span class="pcard-n">${String(i + 1).padStart(2, "0")}</span>
      <div class="pcard-actions">
        <button type="button" class="mini" data-act="up" aria-label="Move up" ${i === 0 ? "disabled" : ""}>↑</button>
        <button type="button" class="mini" data-act="down" aria-label="Move down" ${i === questions.length - 1 ? "disabled" : ""}>↓</button>
        <button type="button" class="mini" data-act="del" aria-label="Delete question">Delete</button>
      </div>
    </div>
    <div class="pcard-q edit" contenteditable="plaintext-only" spellcheck="false" data-field="q" data-placeholder="Type the question…">${esc(q.text)}</div>
    <ol class="pcard-o">${opts}</ol>
    ${q.options.length < 5 ? `<button type="button" class="add-opt" data-act="addopt">+ option</button>` : ""}
    <ul class="pcard-issues">${q.issues.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
  </li>`;
}

function renderCards() {
  preview.innerHTML = questions.map(cardHTML).join("");
  renderStatus();
}

function renderStatus() {
  countEl.textContent = questions.length;
  displayBtn.disabled = questions.length === 0;
  tidyBtn.disabled = questions.length === 0;
  $("addQBtn").hidden = questions.length === 0;

  const flagged = questions.filter((q) => q.issues.length).length;
  issuesChip.hidden = flagged === 0;
  issuesChip.textContent = `${flagged} need${flagged === 1 ? "s" : ""} a look →`;
  okChip.hidden = flagged > 0 || questions.length === 0;

  // Update each card's flag and issue list in place, so typing doesn't lose the caret.
  for (const card of preview.children) {
    const q = questions[Number(card.dataset.i)];
    if (!q) continue;
    card.classList.toggle("flagged", q.issues.length > 0);
    card.querySelector(".pcard-issues").innerHTML = q.issues.map((t) => `<li>${esc(t)}</li>`).join("");
  }

  const n = skipped.length;
  skippedEl.hidden = n === 0;
  skippedEl.textContent = `Left out ${n} line${n === 1 ? "" : "s"} with no options: ${skipped
    .map((b) => `“${b.text.slice(0, 28)}${b.text.length > 28 ? "…" : ""}”`)
    .join(", ")}`;
  skippedEl.title = skipped.map((b) => b.text).join("\n");
}

preview.addEventListener("input", (e) => {
  const el = e.target.closest(".edit");
  if (!el) return;
  const q = questions[Number(el.closest(".pcard").dataset.i)];
  const text = el.textContent.replace(/\s+/g, " ").trim();
  if (el.dataset.field === "q") q.text = text;
  else q.options[Number(el.dataset.j)].text = text;
  syncFromCards();
});

preview.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.closest(".edit")) {
    e.preventDefault();
    e.target.blur();
  }
});

preview.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const i = Number(btn.closest(".pcard").dataset.i);
  const q = questions[i];
  const act = btn.dataset.act;
  if (act === "up" && i > 0) [questions[i - 1], questions[i]] = [q, questions[i - 1]];
  else if (act === "down" && i < questions.length - 1) [questions[i + 1], questions[i]] = [q, questions[i + 1]];
  else if (act === "del") questions.splice(i, 1);
  else if (act === "addopt") q.options.push({ letter: "", text: "" });
  else if (act === "delopt") q.options.splice(Number(btn.dataset.j), 1);
  syncFromCards({ rerender: true });

  if (act === "addopt") preview.children[i]?.querySelector(".pcard-o li:last-child .edit")?.focus();
  else if (act === "up" || act === "down") {
    const to = act === "up" ? i - 1 : i + 1;
    preview.children[to]?.querySelector(`[data-act="${act}"]`)?.focus();
  }
});

$("addQBtn").addEventListener("click", () => {
  questions.push({ text: "", options: LETTERS.slice(0, 4).split("").map(() => ({ letter: "", text: "" })) });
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
  setText(serialize(questions));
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

function setSeconds(s) {
  seconds = s;
  store.set("pq.seconds", String(s));
  for (const b of chips.querySelectorAll("button")) {
    b.setAttribute("aria-checked", String(Number(b.dataset.sec) === s));
  }
}

input.addEventListener("input", () => {
  store.set("pq.text", input.value);
  beforeTidy = null;
  undoBtn.hidden = true;
  parseInput();
});
$("sampleBtn").addEventListener("click", () => {
  setText(SAMPLE);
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

setSeconds([20, 30, 40, 60].includes(seconds) ? seconds : 40);
parseInput();

// ---------------- Stage ----------------
const stage = $("stage");
const slide = $("slide");
const qEl = $("question");
const optsEl = $("options");
const finish = $("finish");
const clock = $("clock");
const clockNum = $("clockNum");
const clockFill = $("clockFill");
const barFill = $("barFill");
const pauseLabel = $("pauseLabel");
const pausedBadge = $("pausedBadge");
const RING = 2 * Math.PI * 52;

let idx = 0;
let remaining = 0; // ms
let lastTick = 0;
let paused = false;
let running = false;
let raf = 0;
let audio = null;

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

// Shrink the slide's scale until the question and options fit the screen.
function fit() {
  let s = 1;
  slide.style.setProperty("--s", s);
  while (slide.scrollHeight > slide.clientHeight + 1 && s > 0.35) {
    s -= 0.04;
    slide.style.setProperty("--s", s.toFixed(2));
  }
}

function render() {
  const q = questions[idx];
  $("qNum").textContent = idx + 1;
  $("qTotal").textContent = questions.length;
  qEl.textContent = q.text || "…";
  optsEl.className = "options" + (q.options.some((o) => o.text.length > 48) ? " single" : "");
  optsEl.innerHTML = q.options
    .map(
      (o, i) =>
        `<li class="opt" style="animation-delay:${120 + i * 70}ms"><span class="opt-letter">${LETTERS[i]}</span><span class="opt-text">${esc(o.text)}</span></li>`,
    )
    .join("");
  slide.classList.remove("enter");
  void slide.offsetWidth;
  slide.classList.add("enter");
  fit();
}

function paintTimer() {
  const total = seconds * 1000;
  const frac = Math.max(0, remaining / total);
  clockNum.textContent = Math.ceil(remaining / 1000);
  clockFill.style.strokeDashoffset = String(RING * (1 - frac));
  barFill.style.transform = `scaleX(${frac})`;
  clock.classList.toggle("low", remaining <= 5000 && remaining > 0);
}

function go(i) {
  if (i >= questions.length) return end();
  idx = Math.max(0, i);
  remaining = seconds * 1000;
  lastTick = performance.now();
  slide.hidden = false;
  finish.hidden = true;
  $("pauseBtn").parentElement.hidden = false;
  render();
  paintTimer();
  chime();
}

function loop(now) {
  if (!running) return;
  if (!paused) {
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
  remaining = 0;
  paintTimer();
  clock.classList.remove("low");
  slide.hidden = true;
  finish.hidden = false;
  $("pauseBtn").parentElement.hidden = true;
  $("finishCount").textContent = questions.length;
  chime();
}

function startShow() {
  if (!questions.length) return;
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
    return go(questions.length - 1);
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
    if (running) setPaused(!paused);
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
