// Score Sheets: per class/subject records of test and exam scores, with totals, grades,
// positions and a print layout. Everything is saved in this browser's localStorage.

import { crestSVG, SCHOOL } from "./crest.js";
import { GRADES, PASS_MARK, TERMS, esc, ordinal, fmt, gradeFor, compute } from "./grading.js";
import { sheetLink, decodeLinkData, findLinkData, hashData } from "./share.js";
import { parseRapid } from "./intake.js";

const $ = (id) => document.getElementById(id);
const KEY = "pq.sheets";

const uid = () => Math.random().toString(36).slice(2, 10);

function currentSession() {
  const d = new Date();
  const y = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1; // sessions start in September
  return `${y}/${y + 1}`;
}

function newSheet(from) {
  return {
    id: uid(),
    school: from?.school ?? "Primpac School",
    className: from?.className ?? "",
    subject: "",
    term: from?.term ?? TERMS[0],
    session: from?.session ?? currentSession(),
    teacher: from?.teacher ?? "",
    columns: from?.columns.map((c) => ({ ...c, id: uid() })) ?? [
      { id: uid(), name: "1st Test", max: 20 },
      { id: uid(), name: "2nd Test", max: 20 },
      { id: uid(), name: "Exam", max: 60 },
    ],
    students: [],
    printOrder: "entered",
    updated: Date.now(),
  };
}

// ---------------- Storage ----------------
let sheets = load();
let activeId = (() => {
  try {
    return sessionStorage.getItem("pq.activeSheet");
  } catch {
    return null;
  }
})();

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
let saveFailed = false;
function save() {
  const s = active();
  if (s) s.updated = Date.now();
  try {
    localStorage.setItem(KEY, JSON.stringify(sheets));
    saveFailed = false;
  } catch {
    if (!saveFailed) alert("This browser couldn't save the sheet. Download a backup so nothing is lost.");
    saveFailed = true;
  }
  renderList();
}
export const getSheets = () => sheets;
export const getActive = () => active();
export { newSheet, uid, currentSession };

// Sheets filled from a photo: new ones are added, changed ones are already updated in place.
export function saveFromIntake(created, openId) {
  sheets.push(...created);
  try {
    localStorage.setItem(KEY, JSON.stringify(sheets));
  } catch {
    alert("This browser couldn't save the sheets. Download a backup so nothing is lost.");
  }
  document.dispatchEvent(new CustomEvent("sheets-changed"));
  setActive(openId ?? activeId);
}
// Sheets changed elsewhere (e.g. two spellings of a student merged in Report Cards).
export function sheetsEdited() {
  try {
    localStorage.setItem(KEY, JSON.stringify(sheets));
  } catch {
    alert("This browser couldn't save the sheets. Download a backup so nothing is lost.");
  }
  renderList();
  document.dispatchEvent(new CustomEvent("sheets-changed"));
}
export { compute, sheetTitle, esc, ordinal, fmt, download, slug, gradeFor, GRADES, PASS_MARK, TERMS };
const active = () => sheets.find((s) => s.id === activeId) ?? null;
function setActive(id) {
  activeId = id;
  try {
    sessionStorage.setItem("pq.activeSheet", id ?? "");
  } catch {}
  renderList();
  renderEditor();
}

// ---------------- Sheet list ----------------
const sheetList = $("sheetList");

function sheetTitle(s) {
  return [s.className, s.subject].filter(Boolean).join(" · ") || "Untitled sheet";
}

function renderList() {
  sheetList.innerHTML = sheets.length
    ? [...sheets]
        .sort((a, b) => b.updated - a.updated)
        .map(
          (s) => `<li>
            <button type="button" class="sheet-item${s.id === activeId ? " on" : ""}" data-id="${s.id}">
              <span class="sheet-item-title">${esc(sheetTitle(s))}</span>
              <span class="mono small">${esc(s.term)} · ${esc(s.session)} · ${s.students.length} student${s.students.length === 1 ? "" : "s"}</span>
            </button>
          </li>`,
        )
        .join("")
    : `<li class="sheet-empty">No sheets yet.</li>`;
}

sheetList.addEventListener("click", (e) => {
  const b = e.target.closest(".sheet-item");
  if (b) setActive(b.dataset.id);
});

$("newSheetBtn").addEventListener("click", () => {
  const s = newSheet(active());
  sheets.push(s);
  save();
  setActive(s.id);
  $("sheetEditor").querySelector('[data-meta="className"]')?.focus();
});

// ---------------- Editor ----------------
const editor = $("sheetEditor");

function metaField(label, key, value, attrs = "") {
  return `<label class="field"><span class="mono small">${label}</span><input data-meta="${key}" value="${esc(value)}" ${attrs} /></label>`;
}

function renderEditor() {
  const s = active();
  if (!s) {
    editor.innerHTML = `<div class="sc-empty">
      <h2>Start a score sheet</h2>
      <p>Make one sheet for each class and subject, e.g. <b>JSS 1 · Mathematics</b>. Add the students’ names once and type in their test and exam scores as they come.</p>
      <p>Results already on paper? <b>Read a paper sheet</b> makes the sheets from a photo.</p>
      <div class="sc-empty-btns">
        <button type="button" class="tidy-btn" data-act="new">+ New sheet</button>
        <button type="button" class="tidy-btn" data-act="photo">Read a paper sheet</button>
      </div>
    </div>`;
    return;
  }

  const cols = s.columns
    .map(
      (c) => `<div class="col-chip" data-col="${c.id}">
        <input class="col-name" data-colfield="name" value="${esc(c.name)}" aria-label="Column name" />
        <span class="mono small">out of</span>
        <input class="col-max" data-colfield="max" type="number" min="1" max="1000" value="${c.max}" aria-label="Maximum score for ${esc(c.name)}" />
        ${s.columns.length > 1 ? `<button type="button" class="mini" data-act="delcol" aria-label="Remove ${esc(c.name)}">×</button>` : ""}
      </div>`,
    )
    .join("");

  editor.innerHTML = `
    <div class="sc-card">
      <div class="sc-card-head">
        <h2>${esc(sheetTitle(s))}</h2>
        <div class="sc-card-actions">
          <button type="button" class="mini send" data-act="send" aria-expanded="false" aria-controls="sendPanel">Send sheet ↗</button>
          <button type="button" class="mini" data-act="dup" title="A new sheet for this class with the same pupils, ready for the next subject">New subject, same students</button>
          <button type="button" class="mini danger" data-act="delsheet">Delete sheet</button>
        </div>
      </div>
      <div class="send-panel" id="sendPanel" hidden>
        <p><b>Send this sheet to the class teacher.</b> The link holds the whole sheet, scores included, so send it only to them. If you change any scores later, send a fresh link; the newer one replaces the old.</p>
        <div class="send-link">
          <input id="sendLink" readonly aria-label="Sheet link" value="Making link…" />
          <button type="button" class="tidy-btn" data-act="copyLink">Copy link</button>
        </div>
        <div class="send-alt">
          <button type="button" class="link-btn" data-act="whatsapp">Share on WhatsApp</button>
          <button type="button" class="link-btn" data-act="saveFile">Save as a file instead</button>
        </div>
      </div>
      <div class="meta-grid">
        ${metaField("School", "school", s.school)}
        ${metaField("Class", "className", s.className, 'placeholder="e.g. JSS 1"')}
        ${metaField("Subject", "subject", s.subject, 'placeholder="e.g. Mathematics"')}
        <label class="field"><span class="mono small">Term</span>
          <select data-meta="term">${TERMS.map((t) => `<option${t === s.term ? " selected" : ""}>${t}</option>`).join("")}</select>
        </label>
        ${metaField("Session", "session", s.session, 'placeholder="2026/2027"')}
        ${metaField("Class teacher", "teacher", s.teacher, 'placeholder="Name"')}
      </div>

      <div class="cols-row">
        <span class="mono small cols-label">Score columns</span>
        <div class="cols">${cols}</div>
        <button type="button" class="add-opt" data-act="addcol">+ column</button>
        <span class="mono small cols-total" id="maxTotal"></span>
      </div>
    </div>

    <div class="sc-card sc-table-card">
      <div class="table-scroll">
        <table class="score-table" id="scoreTable">
          <thead>
            <tr>
              <th class="num">S/N</th>
              <th class="name">Student’s name</th>
              ${s.columns.map((c) => `<th class="score">${esc(c.name)}<small>/${c.max}</small></th>`).join("")}
              <th class="calc">Total<small>/${s.columns.reduce((a, c) => a + (Number(c.max) || 0), 0)}</small></th>
              <th class="calc">Grade</th>
              <th class="calc">Position</th>
              <th class="calc remark">Remark</th>
              <th></th>
            </tr>
          </thead>
          <tbody id="scoreBody">${s.students.map((st, i) => rowHTML(s, st, i)).join("")}</tbody>
        </table>
      </div>
      <div class="add-row">
        <button type="button" class="add-opt" data-act="addrow">+ Add student</button>
        <details class="bulk">
          <summary class="add-opt">Paste a list of names</summary>
          <textarea id="bulkNames" rows="6" placeholder="One name per line&#10;Adaeze Okafor&#10;Tunde Bello&#10;…"></textarea>
          <button type="button" class="tidy-btn" data-act="bulk">Add these names</button>
        </details>
        ${
          s.students.length
            ? `<details class="bulk rapid" id="rapid">
          <summary class="add-opt">Type scores fast</summary>
          <p class="rapid-how">One line per student, in the order of the list: <b>${s.columns.map((c) => esc(c.name)).join(" ")}</b>, with spaces between. Add the total from the paper at the end and it’s checked for you. Type <b>-</b> for a missing score.</p>
          <label class="field compact rapid-start"><span class="mono small">Start from</span>
            <select id="rapidStart">${s.students.map((st, i) => `<option value="${i}">${i + 1}. ${esc(st.name || "(no name)")}</option>`).join("")}</select>
          </label>
          <div class="rapid-grid">
            <textarea id="rapidBox" rows="8" spellcheck="false" placeholder="${s.columns.map((c) => Math.round(c.max * 0.6)).join(" ")}\n${s.columns.map((c) => Math.round(c.max * 0.7)).join(" ")} ${s.columns.reduce((a, c) => a + Math.round(c.max * 0.7), 0)}"></textarea>
            <ol class="rapid-preview" id="rapidPreview"></ol>
          </div>
          <button type="button" class="tidy-btn" data-act="rapid">Fill in these scores</button>
        </details>`
            : ""
        }
      </div>
      <p class="mono small table-hint">Enter moves down the column, so you can type one test for the whole class in one go.</p>
    </div>

    <div class="sc-card sc-foot">
      <dl class="summary" id="summary"></dl>
      <div class="print-row">
        <label class="field compact"><span class="mono small">Print order</span>
          <select data-meta="printOrder">
            <option value="entered"${s.printOrder === "entered" ? " selected" : ""}>As entered</option>
            <option value="alpha"${s.printOrder === "alpha" ? " selected" : ""}>A to Z</option>
            <option value="position"${s.printOrder === "position" ? " selected" : ""}>By position</option>
          </select>
        </label>
        <button type="button" class="link-btn" data-act="csv">Download as spreadsheet (CSV)</button>
        <div class="glass-button-wrap print-btn">
          <button type="button" class="glass-button" data-act="print">
            <span class="glass-button-text">Print score sheet</span>
          </button>
          <div class="glass-button-shadow"></div>
        </div>
      </div>
    </div>`;
  refreshCalcs();
}

function rowHTML(s, st, i) {
  return `<tr data-st="${st.id}">
    <td class="num">${i + 1}</td>
    <td class="name"><input data-name value="${esc(st.name)}" placeholder="Student’s name" aria-label="Student ${i + 1} name" /></td>
    ${s.columns
      .map(
        (c) =>
          `<td class="score"><input data-score="${c.id}" type="number" inputmode="decimal" min="0" max="${c.max}" step="any" value="${st.scores[c.id] ?? ""}" aria-label="${esc(c.name)} for student ${i + 1}" /></td>`,
      )
      .join("")}
    <td class="calc" data-out="total"></td>
    <td class="calc" data-out="grade"></td>
    <td class="calc" data-out="position"></td>
    <td class="calc remark" data-out="remark"></td>
    <td><button type="button" class="mini row-del" data-act="delrow" aria-label="Remove student ${i + 1}">×</button></td>
  </tr>`;
}

// Update totals, grades, positions and the summary without rebuilding inputs (keeps focus).
function refreshCalcs() {
  const s = active();
  if (!s) return;
  const { rows, summary } = compute(s);
  for (const r of rows) {
    const tr = editor.querySelector(`tr[data-st="${r.st.id}"]`);
    if (!tr) continue;
    tr.querySelector('[data-out="total"]').textContent = r.any ? fmt(r.total) : "";
    tr.querySelector('[data-out="grade"]').textContent = r.grade;
    tr.querySelector('[data-out="grade"]').dataset.g = r.grade;
    tr.querySelector('[data-out="position"]').textContent = r.position ? ordinal(r.position) : "";
    tr.querySelector('[data-out="remark"]').textContent = r.remark;
  }
  $("maxTotal").textContent = `Total marks: ${summary.maxTotal}`;
  $("summary").innerHTML = summaryHTML(summary);
}

function summaryHTML(m) {
  const d = (v) => (v == null ? "–" : fmt(v));
  return `
    <div><dt>Students</dt><dd>${m.count}</dd></div>
    <div><dt>Class average</dt><dd>${d(m.average)}</dd></div>
    <div><dt>Highest</dt><dd>${d(m.highest)}</dd></div>
    <div><dt>Lowest</dt><dd>${d(m.lowest)}</dd></div>
    <div><dt>Passed (${PASS_MARK}%+)</dt><dd>${m.scored ? `${m.passed}/${m.scored}` : "–"}</dd></div>`;
}

editor.addEventListener("input", (e) => {
  const s = active();
  if (!s) return;
  const t = e.target;
  if (t.id === "rapidBox") return renderRapid();

  if (t.dataset.meta) {
    s[t.dataset.meta] = t.value;
    save();
    const h = editor.querySelector(".sc-card-head h2");
    if (h) h.textContent = sheetTitle(s);
    return;
  }

  const colEl = t.closest("[data-col]");
  if (colEl) {
    const c = s.columns.find((x) => x.id === colEl.dataset.col);
    if (t.dataset.colfield === "name") c.name = t.value;
    else c.max = Math.max(1, Number(t.value) || 1);
    save();
    return; // headers rebuild on blur (change event) so typing isn't interrupted
  }

  const tr = t.closest("tr[data-st]");
  if (!tr) return;
  const st = s.students.find((x) => x.id === tr.dataset.st);
  if ("name" in t.dataset) st.name = t.value;
  else if (t.dataset.score) {
    const c = s.columns.find((x) => x.id === t.dataset.score);
    if (t.value === "") st.scores[c.id] = null;
    else {
      const v = Number(t.value);
      const over = v > c.max || v < 0;
      t.classList.toggle("over", over);
      t.title = over ? `${c.name} is out of ${c.max}` : "";
      st.scores[c.id] = Number.isFinite(v) ? v : null;
    }
    refreshCalcs();
  }
  save();
});

// Column name/max edits rebuild the table headers once the field is left.
editor.addEventListener("change", (e) => {
  if (e.target.id === "rapidStart") return renderRapid();
  if (e.target.closest("[data-col]")) renderEditor();
});

// ---------------- Type scores fast ----------------
function rapidRows() {
  const s = active();
  const start = Number($("rapidStart")?.value ?? 0);
  const lines = parseRapid($("rapidBox")?.value ?? "", s.columns.length);
  return lines.map((l, i) => {
    const st = s.students[start + i];
    const problems = [...l.problems];
    l.scores.forEach((v, j) => {
      if (v != null && (v < 0 || v > s.columns[j].max)) problems.push(`${s.columns[j].name} is out of ${s.columns[j].max}`);
    });
    if (!st) problems.push("no student left on the list for this line");
    return { ...l, st, problems };
  });
}

function renderRapid() {
  const out = $("rapidPreview");
  if (!out) return;
  const rows = rapidRows();
  out.innerHTML = rows
    .map(
      (r) => `<li class="${r.problems.length ? "bad" : ""}"><span>${esc(r.st?.name || "–")}</span><b>${r.scores
        .map((v) => (v == null ? "–" : v))
        .join(" · ")}</b>${r.problems.length ? `<em>${esc(r.problems.join("; "))}</em>` : ""}</li>`,
    )
    .join("");
}

editor.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  const t = e.target;
  const tr = t.closest("tr[data-st]");
  if (!tr) return;
  e.preventDefault();
  const sel = "name" in t.dataset ? "[data-name]" : `[data-score="${t.dataset.score}"]`;
  const next = tr.nextElementSibling?.querySelector(sel);
  if (next) next.focus(), next.select?.();
  else if ("name" in t.dataset) {
    addRows([""]);
    editor.querySelector("#scoreBody tr:last-child [data-name]")?.focus();
  } else t.blur();
});

function addRows(names) {
  const s = active();
  for (const name of names) s.students.push({ id: uid(), name, scores: {} });
  save();
  renderEditor();
}

editor.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const s = active();
  const act = b.dataset.act;

  if (act === "new") return $("newSheetBtn").click();
  if (!s) return;

  if (act === "addrow") {
    addRows([""]);
    editor.querySelector("#scoreBody tr:last-child [data-name]")?.focus();
  } else if (act === "delrow") {
    const id = b.closest("tr").dataset.st;
    const st = s.students.find((x) => x.id === id);
    const hasScores = Object.values(st.scores).some((v) => v != null);
    if (hasScores && !confirm(`Remove ${st.name || "this student"} and their scores?`)) return;
    s.students = s.students.filter((x) => x.id !== id);
    save();
    renderEditor();
  } else if (act === "rapid") {
    const rows = rapidRows();
    if (!rows.length) return $("rapidBox").focus();
    const bad = rows.filter((r) => r.problems.length).length;
    if (bad && !confirm(`${bad} line${bad === 1 ? " has" : "s have"} a problem (marked in orange). Fill in the scores anyway?`)) return;
    let n = 0;
    for (const r of rows) {
      if (!r.st) continue;
      r.scores.forEach((v, j) => {
        if (j < r.given) r.st.scores[s.columns[j].id] = v; // "-" clears; scores not typed are left alone
      });
      n++;
    }
    save();
    renderEditor();
    const msg = editor.querySelector(".table-hint");
    if (msg) msg.textContent = `Filled in scores for ${n} student${n === 1 ? "" : "s"}. Check them against the paper.`;
  } else if (act === "bulk") {
    const names = $("bulkNames")
      .value.split("\n")
      .map((n) => n.replace(/^\s*\d+[.)]\s*/, "").trim())
      .filter(Boolean);
    if (names.length) addRows(names);
  } else if (act === "addcol") {
    s.columns.push({ id: uid(), name: `Test ${s.columns.length + 1}`, max: 10 });
    save();
    renderEditor();
  } else if (act === "delcol") {
    const id = b.closest("[data-col]").dataset.col;
    const c = s.columns.find((x) => x.id === id);
    const used = s.students.some((st) => st.scores[id] != null);
    if (used && !confirm(`Remove the “${c.name}” column and all its scores?`)) return;
    s.columns = s.columns.filter((x) => x.id !== id);
    for (const st of s.students) delete st.scores[id];
    save();
    renderEditor();
  } else if (act === "dup") {
    // Same class, students and columns, blank scores: for the next subject.
    const copy = newSheet(s);
    copy.students = s.students.map((st) => ({ id: uid(), name: st.name, scores: {} }));
    sheets.push(copy);
    save();
    setActive(copy.id);
    editor.querySelector('[data-meta="subject"]')?.focus();
  } else if (act === "delsheet") {
    if (!confirm(`Delete “${sheetTitle(s)}” and all its scores? This can’t be undone.`)) return;
    sheets = sheets.filter((x) => x.id !== s.id);
    save();
    setActive(sheets[0]?.id ?? null);
  } else if (act === "send") {
    const panel = $("sendPanel");
    panel.hidden = !panel.hidden;
    b.setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) {
      const input = $("sendLink");
      sheetLink(s)
        .then((link) => {
          input.value = link;
          input.select();
        })
        .catch(() => (input.value = "This browser can’t make links. Use “Save as a file instead”."));
    }
  } else if (act === "copyLink") {
    const input = $("sendLink");
    sheetLink(s).then(async (link) => {
      input.value = link;
      try {
        await navigator.clipboard.writeText(link);
      } catch {
        input.select();
        document.execCommand?.("copy");
      }
      b.textContent = "Copied ✓";
      setTimeout(() => (b.textContent = "Copy link"), 1800);
    });
  } else if (act === "whatsapp") {
    sheetLink(s).then((link) => {
      const text = `${sheetTitle(s)} (${s.term}, ${s.session}) score sheet: ${link}`;
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    });
  } else if (act === "saveFile") {
    const file = `${slug(sheetTitle(s))}-${slug(s.term)}.primpac.json`;
    download(file, JSON.stringify({ app: "primpac", version: 1, kind: "sheet", sheets: [s] }, null, 2), "application/json");
  } else if (act === "csv") {
    downloadCSV(s);
  } else if (act === "print") {
    printSheet(s);
  }
});

// ---------------- Print ----------------
function orderedRows(s) {
  const { rows, summary } = compute(s);
  const list = rows.filter((r) => r.st.name.trim() || r.any);
  if (s.printOrder === "alpha") list.sort((a, b) => a.st.name.localeCompare(b.st.name));
  if (s.printOrder === "position") list.sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9));
  return { list, summary };
}

export function printHeader(school, subtitle) {
  return `<header class="p-head">
      <div class="p-crest">${crestSVG({ size: 46 })}</div>
      <div>
        <h1>${esc(school || SCHOOL.name)}</h1>
        <p>${subtitle}</p>
      </div>
    </header>`;
}

export const gradeKey = () =>
  `<p class="p-key"><b>Grading:</b> ${GRADES.map((g, i) => `${g.grade} ${i === 0 ? `${g.min}–100` : `${g.min}–${GRADES[i - 1].min - 1}`}% (${g.remark})`).join(" · ")}</p>`;


function printSheet(s) {
  const { list, summary } = orderedRows(s);
  const d = (v) => (v == null ? "–" : fmt(v));
  $("printArea").innerHTML = `
    ${printHeader(s.school, "Continuous Assessment &amp; Examination Score Sheet")}
    <table class="p-meta">
      <tr><th>Class</th><td>${esc(s.className)}</td><th>Subject</th><td>${esc(s.subject)}</td></tr>
      <tr><th>Term</th><td>${esc(s.term)}</td><th>Session</th><td>${esc(s.session)}</td></tr>
      <tr><th>Class teacher</th><td colspan="3">${esc(s.teacher)}</td></tr>
    </table>
    <table class="p-table">
      <thead><tr>
        <th>S/N</th><th class="l">Student’s name</th>
        ${s.columns.map((c) => `<th>${esc(c.name)}<br /><small>(${c.max})</small></th>`).join("")}
        <th>Total<br /><small>(${summary.maxTotal})</small></th><th>Grade</th><th>Position</th><th class="l">Remark</th>
      </tr></thead>
      <tbody>${list
        .map(
          (r, i) => `<tr>
          <td>${i + 1}</td><td class="l">${esc(r.st.name)}</td>
          ${s.columns.map((c) => `<td>${r.st.scores[c.id] ?? ""}</td>`).join("")}
          <td><b>${r.any ? fmt(r.total) : ""}</b></td><td>${r.grade}</td>
          <td>${r.position ? ordinal(r.position) : ""}</td><td class="l">${r.remark}</td>
        </tr>`,
        )
        .join("")}</tbody>
    </table>
    <div class="p-foot">
      <table class="p-summary">
        <tr><th>No. of students</th><td>${summary.count}</td><th>Class average</th><td>${d(summary.average)}</td></tr>
        <tr><th>Highest score</th><td>${d(summary.highest)}</td><th>Lowest score</th><td>${d(summary.lowest)}</td></tr>
        <tr><th>Passed (${PASS_MARK}% and above)</th><td colspan="3">${summary.scored ? `${summary.passed} of ${summary.scored}` : "–"}</td></tr>
      </table>
      ${gradeKey()}
      <div class="p-sign">
        <div><span></span>Class teacher’s signature &amp; date</div>
        <div><span></span>Head teacher’s signature &amp; date</div>
      </div>
    </div>`;
  printNow(`${sheetTitle(s)} - ${s.term} ${s.session}`);
}

export function printNow(title) {
  const before = document.title;
  document.title = title;
  window.print();
  document.title = before;
}

// ---------------- CSV & backup ----------------
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const slug = (s) => s.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "sheet";

function downloadCSV(s) {
  const { list } = orderedRows(s);
  const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["S/N", "Name", ...s.columns.map((c) => `${c.name} (${c.max})`), "Total", "Grade", "Position", "Remark"];
  const lines = list.map((r, i) => [
    i + 1,
    r.st.name,
    ...s.columns.map((c) => r.st.scores[c.id] ?? ""),
    r.any ? fmt(r.total) : "",
    r.grade,
    r.position ? ordinal(r.position) : "",
    r.remark,
  ]);
  const text = [head, ...lines].map((l) => l.map(cell).join(",")).join("\r\n");
  download(`${slug(sheetTitle(s))}-${slug(s.term)}.csv`, "﻿" + text, "text/csv");
}

$("exportBtn").addEventListener("click", () => {
  const day = new Date().toISOString().slice(0, 10);
  download(`primpac-scores-backup-${day}.json`, JSON.stringify({ app: "primpac", version: 1, sheets }, null, 2), "application/json");
});

// Add sheets from files (a teacher's sent sheet, or a full backup). A sheet already here
// with the same id is replaced only when the file's copy is newer.
export async function importFiles(files) {
  const incoming = [];
  const bad = [];
  for (const file of files) {
    try {
      const data = JSON.parse(await file.text());
      const list = ((Array.isArray(data) ? data : data.sheets) ?? []).filter(
        (x) => x && x.id && Array.isArray(x.columns) && Array.isArray(x.students),
      );
      if (!list.length) throw 0;
      incoming.push(...list);
    } catch {
      bad.push(file.name);
    }
  }
  return mergeSheets(incoming, bad);
}

// Sheets from pasted text holding one or more sheet links.
export async function importLinks(text) {
  const datas = findLinkData(text);
  if (!datas.length) {
    alert("No sheet links found. Paste the link a teacher sent you; it contains “#get=”.");
    return null;
  }
  const incoming = [];
  const bad = [];
  for (const [i, d] of datas.entries()) {
    try {
      incoming.push(await decodeLinkData(d));
    } catch {
      bad.push(`link ${i + 1} (it may have been cut off when copied)`);
    }
  }
  return mergeSheets(incoming, bad);
}

function mergeSheets(incoming, bad = []) {
  const report = { added: [], updated: [], older: [], bad };
  for (const sh of incoming) {
    const i = sheets.findIndex((x) => x.id === sh.id);
    if (i < 0) {
      sheets.push(sh);
      report.added.push(sheetTitle(sh));
    } else if ((sh.updated ?? 0) > (sheets[i].updated ?? 0)) {
      sheets[i] = sh;
      report.updated.push(sheetTitle(sh));
    } else report.older.push(sheetTitle(sh));
  }
  if (report.added.length || report.updated.length) {
    const keep = activeId;
    try {
      localStorage.setItem(KEY, JSON.stringify(sheets));
    } catch {
      alert("This browser couldn't save the uploaded sheets. Free up space or use another browser.");
    }
    renderList();
    if (keep) renderEditor();
  }
  const lines = [];
  if (report.added.length) lines.push(`Added: ${report.added.join(", ")}`);
  if (report.updated.length) lines.push(`Updated to the newer copy: ${report.updated.join(", ")}`);
  if (report.older.length) lines.push(`Already up to date: ${report.older.join(", ")}`);
  if (report.bad.length) lines.push(`Couldn’t read: ${report.bad.join(", ")}`);
  alert(lines.join("\n\n") || "Nothing to add.");
  document.dispatchEvent(new CustomEvent("sheets-changed"));
  return report;
}

$("importInput").addEventListener("change", async (e) => {
  const files = [...(e.target.files ?? [])];
  e.target.value = "";
  if (!files.length) return;
  const r = await importFiles(files);
  if (!activeId && sheets.length) setActive(sheets[0].id);
  else if (r.added.length === 1 && files.length === 1) setActive(sheets.at(-1).id);
});

// ---------------- Views ----------------
const VIEWS = { board: ["setup", "Question Board"], scores: ["scores", "Score Sheets"], reports: ["reports", "Report Cards"] };
function route() {
  const view = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : "board";
  for (const [k, [id]] of Object.entries(VIEWS)) $(id).hidden = k !== view;
  $("brandSub").textContent = VIEWS[view][1];
  document.dispatchEvent(new CustomEvent("view", { detail: view }));
  for (const a of document.querySelectorAll(".tabs a")) {
    a.toggleAttribute("aria-current", a.dataset.view === view);
    if (a.dataset.view === view) a.setAttribute("aria-current", "page");
  }
}
// Opening a sheet link (#get=…) adds the sheet, then shows Report Cards. The long link is
// swapped out of the address bar and history straight away.
async function openSheetLink() {
  const data = hashData(location.hash);
  if (!data) return false;
  history.replaceState(null, "", `${location.pathname}#reports`);
  route();
  await importLinks(`#get=${data}`);
  return true;
}

window.addEventListener("hashchange", () => {
  if (hashData(location.hash)) openSheetLink();
  else route();
});
if (!hashData(location.hash)) route();
else openSheetLink();
if (!active()) activeId = sheets[0]?.id ?? null;
renderList();
renderEditor();
