import { parseQuestions } from "./parser.js";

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
const displayBtn = $("displayBtn");
const chips = $("chips");
const soundToggle = $("soundToggle");

let questions = [];
let seconds = Number(store.get("pq.seconds")) || 40;
soundToggle.checked = store.get("pq.sound") !== "off";
input.value = store.get("pq.text") ?? "";

function esc(s) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

function refresh() {
  const parsed = parseQuestions(input.value);
  questions = parsed.questions;
  countEl.textContent = questions.length;
  displayBtn.disabled = questions.length === 0;

  preview.innerHTML = questions
    .map(
      (q, i) => `<li class="pcard">
        <span class="pcard-n">${String(i + 1).padStart(2, "0")}</span>
        <span class="pcard-q">${esc(q.text)}</span>
        <ul class="pcard-o">${q.options.map((o) => `<li><b>${o.letter}</b>${esc(o.text)}</li>`).join("")}</ul>
      </li>`,
    )
    .join("");

  const n = parsed.skipped.length;
  skippedEl.hidden = n === 0;
  skippedEl.textContent = `${n} block${n === 1 ? "" : "s"} skipped (no options found): ${parsed.skipped
    .map((b) => `“${b.text.slice(0, 30)}${b.text.length > 30 ? "…" : ""}”`)
    .join(", ")}`;
}

function setSeconds(s) {
  seconds = s;
  store.set("pq.seconds", String(s));
  for (const b of chips.querySelectorAll("button")) {
    b.setAttribute("aria-checked", String(Number(b.dataset.sec) === s));
  }
}

input.addEventListener("input", () => {
  store.set("pq.text", input.value);
  refresh();
});
$("sampleBtn").addEventListener("click", () => {
  input.value = SAMPLE;
  store.set("pq.text", SAMPLE);
  refresh();
});
$("clearBtn").addEventListener("click", () => {
  input.value = "";
  store.set("pq.text", "");
  refresh();
  input.focus();
});
chips.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-sec]");
  if (b) setSeconds(Number(b.dataset.sec));
});
soundToggle.addEventListener("change", () => store.set("pq.sound", soundToggle.checked ? "on" : "off"));
displayBtn.addEventListener("click", () => startShow());

setSeconds([20, 30, 40, 60].includes(seconds) ? seconds : 40);
refresh();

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
  qEl.textContent = q.text;
  optsEl.className = "options" + (q.options.some((o) => o.text.length > 48) ? " single" : "");
  optsEl.innerHTML = q.options
    .map(
      (o, i) =>
        `<li class="opt" style="animation-delay:${120 + i * 70}ms"><span class="opt-letter">${o.letter}</span><span class="opt-text">${esc(o.text)}</span></li>`,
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
