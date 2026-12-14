// Report Cards: gathers every subject sheet for one class, term and session, matches pupils
// across subjects by name, and builds a report card per pupil plus a class broadsheet.

import {
  getSheets,
  esc,
  ordinal,
  fmt,
  importFiles,
  importLinks,
  printHeader,
  printNow,
  gradeKey,
  slug,
  download,
} from "./scores.js";
import { groups as groupSheets, compile, autoComment } from "./compile.js";
import { snapshot, reportHTML as cardHTML, saveImage, linkFor, whatsappText, printCard } from "./report-card.js";

const groups = () => groupSheets(getSheets());

const $ = (id) => document.getElementById(id);
const root = $("reportsRoot");
const SETTINGS_KEY = "pq.reports";

// ---------------- Settings (next term date, comments) ----------------
function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") || {};
  } catch {
    return {};
  }
}
let settings = loadSettings();
function groupSettings(key) {
  settings[key] ??= { nextTerm: "", headTeacher: "", teacherComments: {}, headComments: {} };
  return settings[key];
}
function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {}
}

// ---------------- State ----------------
let selKey = null;
let selPupil = null;
try {
  selKey = sessionStorage.getItem("pq.reportGroup");
} catch {}

function select(key) {
  selKey = key;
  selPupil = null;
  try {
    sessionStorage.setItem("pq.reportGroup", key);
  } catch {}
  render();
}

// ---------------- Render ----------------
const d = (v) => (v == null ? "–" : fmt(v));

function render() {
  const gs = groups();
  if (!gs.some((g) => g.key === selKey)) selKey = gs[0]?.key ?? null;
  const group = gs.find((g) => g.key === selKey);

  root.innerHTML = `
    <aside class="sc-list">
      <div class="sc-list-head"><h2>Classes</h2></div>
      <div class="rc-intake">
        <label class="mono small" for="rcLinks">Paste sheet links</label>
        <textarea id="rcLinks" rows="3" placeholder="Paste one or more links teachers sent you. Whole WhatsApp messages are fine."></textarea>
        <button type="button" class="tidy-btn" data-act="addLinks">Add from links</button>
        <label class="link-btn rc-file">
          or upload sheet files
          <input type="file" id="rcUpload" accept="application/json,.json" multiple hidden />
        </label>
      </div>
      <ul class="sheet-list">${
        gs.length
          ? gs
              .map(
                (g) => `<li><button type="button" class="sheet-item${g.key === selKey ? " on" : ""}" data-group="${esc(g.key)}">
                  <span class="sheet-item-title">${esc(g.className)}</span>
                  <span class="mono small">${esc(g.term)} · ${esc(g.session)} · ${g.sheets.length} subject${g.sheets.length === 1 ? "" : "s"}</span>
                </button></li>`,
              )
              .join("")
          : `<li class="sheet-empty">No classes yet.</li>`
      }</ul>
      <div class="sc-backup">
        <p class="mono small">Sheets are grouped by class, term and session, so make sure every teacher types the class the same way (e.g. “Primary 4A”).</p>
      </div>
    </aside>
    <div class="sc-editor">${group ? groupView(group) : emptyView()}</div>`;
}

function emptyView() {
  return `<div class="sc-empty">
    <h2>Put a class’s report cards together</h2>
    <ol class="how">
      <li><b>Each subject teacher</b> fills a score sheet for the class in <a href="#scores">Score Sheets</a>, clicks <b>Send sheet ↗</b> and sends you the link on WhatsApp, SMS or email.</li>
      <li><b>You open the link</b> and the sheet is added here, or paste all the links into <b>Paste sheet links</b> at once. Sheet files work too.</li>
      <li><b>Report cards appear</b> for every pupil with all subjects, totals, average and position. Print them all at once.</li>
    </ol>
  </div>`;
}

function groupView(g) {
  const c = compile(g);
  const st = groupSettings(g.key);
  const gaps = c.pupils.filter((p) => p.missing.length);

  const warnings = [
    ...c.duplicates.map((s) => `${esc(s)} was uploaded more than once; using the newest copy.`),
    ...(gaps.length
      ? [
          `${gaps.length} pupil${gaps.length === 1 ? " is" : "s are"} missing scores in some subjects. Usually the name is spelt differently on one sheet; fix it in Score Sheets.
           <ul class="gap-list">${gaps
             .map((p) => `<li><b>${esc(p.name)}</b>: no scores in ${p.missing.map(esc).join(", ")}</li>`)
             .join("")}</ul>`,
        ]
      : []),
  ];

  return `
    <div class="sc-card">
      <div class="sc-card-head">
        <h2>${esc(g.className)} <span class="muted">· ${esc(g.term)} ${esc(g.session)}</span></h2>
      </div>
      <div class="subject-chips">${c.subjects
        .map(
          (s) => `<span class="subject-chip"><b>${esc(s.name)}</b><span class="mono small">${s.byName.size} pupils${s.teacher ? ` · ${esc(s.teacher)}` : ""}</span></span>`,
        )
        .join("")}</div>
      ${warnings.length ? `<div class="rc-warn">${warnings.map((w) => `<div>${w}</div>`).join("")}</div>` : ""}
      <div class="meta-grid rc-settings">
        <label class="field"><span class="mono small">Next term begins</span><input data-setting="nextTerm" value="${esc(st.nextTerm)}" placeholder="e.g. Monday 12 January 2027" /></label>
        <label class="field"><span class="mono small">Head teacher</span><input data-setting="headTeacher" value="${esc(st.headTeacher)}" placeholder="Name (optional)" /></label>
      </div>
    </div>

    <div class="sc-card sc-table-card">
      <div class="table-scroll">
        <table class="score-table broadsheet">
          <thead><tr>
            <th class="num">S/N</th><th class="name">Pupil</th>
            ${c.subjects.map((s) => `<th class="score">${esc(s.name)}<small>/${s.maxTotal}</small></th>`).join("")}
            <th class="calc">Average</th><th class="calc">Grade</th><th class="calc">Position</th><th></th>
          </tr></thead>
          <tbody>${c.pupils
            .map(
              (p, i) => `<tr data-pupil="${esc(p.key)}" class="${p.key === selPupil ? "on" : ""}">
                <td class="num">${i + 1}</td>
                <td class="name"><button type="button" class="pupil-link" data-act="open">${esc(p.name)}</button></td>
                ${p.results.map((r) => `<td class="${r.scored ? "" : "gap"}">${r.scored ? fmt(r.row.total) : "—"}</td>`).join("")}
                <td class="calc">${p.average == null ? "" : `${fmt(p.average)}%`}</td>
                <td class="calc" data-g="${p.grade}">${p.grade}</td>
                <td class="calc">${p.position ? ordinal(p.position) : ""}</td>
                <td><button type="button" class="mini" data-act="open">View</button></td>
              </tr>`,
            )
            .join("")}</tbody>
        </table>
      </div>
      <p class="mono small table-hint">${c.pupils.length} pupils · ${c.subjects.length} subjects · class average ${c.classAverage == null ? "–" : `${fmt(c.classAverage)}%`}. Click a pupil to see and edit their report card.</p>
    </div>

    <div class="sc-card sc-foot">
      <p class="rc-foot-note">Each report card prints on its own A4 page. The broadsheet prints on one landscape page.</p>
      <div class="print-row">
        <button type="button" class="link-btn" data-act="csv">Broadsheet as spreadsheet (CSV)</button>
        <button type="button" class="link-btn" data-act="printBroadsheet">Print broadsheet</button>
        <button type="button" class="link-btn" data-act="allLinks" ${c.ranked ? "" : "disabled"}>Copy all result links</button>
        <div class="glass-button-wrap print-btn">
          <button type="button" class="glass-button" data-act="printAll" ${c.ranked ? "" : "disabled"}>
            <span class="glass-button-text">Print all ${c.ranked} report cards</span>
          </button>
          <div class="glass-button-shadow"></div>
        </div>
      </div>
    </div>

    ${selPupil ? pupilPanel(g, c, st) : ""}`;
}

function pupilPanel(g, c, st) {
  const p = c.pupils.find((x) => x.key === selPupil);
  if (!p) return "";
  return `<div class="sc-card rc-pupil" id="rcPupil">
    <div class="sc-card-head">
      <h2>${esc(p.name)}</h2>
      <div class="sc-card-actions">
        <button type="button" class="mini" data-act="prevPupil" aria-label="Previous pupil">← Prev</button>
        <button type="button" class="mini" data-act="nextPupil" aria-label="Next pupil">Next →</button>
      </div>
    </div>
    <div class="rc-share">
      <span class="mono small">Send ${esc(p.name.split(" ")[0])}’s result</span>
      <button type="button" class="tidy-btn" data-act="copyResult">Copy link</button>
      <button type="button" class="link-btn" data-act="waResult">WhatsApp</button>
      <button type="button" class="link-btn" data-act="imgResult">Save as image</button>
      <button type="button" class="link-btn" data-act="printOne">Print</button>
      <p class="mono small rc-share-note">The link opens this report card on any phone, with no app or login. Anyone with the link can see it, so send it only to the parent.</p>
    </div>
    <div class="meta-grid rc-comments">
      <label class="field"><span class="mono small">Class teacher’s comment</span>
        <textarea data-comment="teacherComments" rows="2">${esc(st.teacherComments[p.key] ?? autoComment(p.average))}</textarea></label>
      <label class="field"><span class="mono small">Head teacher’s comment</span>
        <textarea data-comment="headComments" rows="2" placeholder="Leave blank to write it by hand">${esc(st.headComments[p.key] ?? "")}</textarea></label>
    </div>
    <div class="paper">${reportHTML(g, c, st, p)}</div>
  </div>`;
}

const reportHTML = (g, c, st, p) => cardHTML(snapshot(g, c, st, p));

function broadsheetHTML(g, c) {
  return `<article class="p-broadsheet">
    ${printHeader(g.school, `Broadsheet · ${esc(g.className)} · ${esc(g.term)} ${esc(g.session)}`)}
    <table class="p-table">
      <thead><tr>
        <th>S/N</th><th class="l">Pupil’s name</th>
        ${c.subjects.map((s) => `<th>${esc(s.name)}<br /><small>(${s.maxTotal})</small></th>`).join("")}
        <th>Total</th><th>Average</th><th>Grade</th><th>Position</th>
      </tr></thead>
      <tbody>${c.pupils
        .map(
          (p, i) => `<tr>
          <td>${i + 1}</td><td class="l">${esc(p.name)}</td>
          ${p.results.map((r) => `<td>${r.scored ? fmt(r.row.total) : "–"}</td>`).join("")}
          <td><b>${p.taken ? fmt(p.total) : ""}</b></td><td>${p.average == null ? "" : `${fmt(p.average)}%`}</td>
          <td>${p.grade}</td><td>${p.position ? ordinal(p.position) : ""}</td>
        </tr>`,
        )
        .join("")}</tbody>
      <tfoot><tr>
        <th></th><th class="l">Subject average</th>
        ${c.subjects
          .map((s) => {
            const t = c.pupils.map((p) => p.results.find((r) => r.subject === s.name)).filter((r) => r?.scored);
            return `<th>${t.length ? fmt(t.reduce((a, r) => a + r.row.total, 0) / t.length) : "–"}</th>`;
          })
          .join("")}
        <th></th><th>${c.classAverage == null ? "–" : `${fmt(c.classAverage)}%`}</th><th></th><th></th>
      </tr></tfoot>
    </table>
    ${gradeKey()}
    <div class="p-sign">
      <div><span></span>Class teacher’s signature &amp; date</div>
      <div><span></span>Head teacher’s signature &amp; date</div>
    </div>
  </article>`;
}

// ---------------- Events ----------------
const current = () => {
  const g = groups().find((x) => x.key === selKey);
  return g ? { g, c: compile(g), st: groupSettings(g.key) } : null;
};

root.addEventListener("click", (e) => {
  const gb = e.target.closest("[data-group]");
  if (gb) return select(gb.dataset.group);

  const b = e.target.closest("[data-act]");
  if (!b) return;
  if (b.dataset.act === "addLinks") {
    const box = $("rcLinks");
    importLinks(box.value).then((r) => {
      if (r && (r.added.length || r.updated.length || r.older.length)) box.value = "";
    });
    return;
  }
  const cur = current();
  if (!cur) return;
  const { g, c, st } = cur;
  const act = b.dataset.act;

  if (act === "open") {
    selPupil = b.closest("tr").dataset.pupil;
    render();
    $("rcPupil")?.scrollIntoView({ behavior: "smooth", block: "start" });
  } else if (act === "prevPupil" || act === "nextPupil") {
    const i = c.pupils.findIndex((p) => p.key === selPupil);
    const n = c.pupils[(i + (act === "nextPupil" ? 1 : -1) + c.pupils.length) % c.pupils.length];
    selPupil = n.key;
    render();
    $("rcPupil")?.scrollIntoView({ block: "start" });
  } else if (act === "printOne") {
    const p = c.pupils.find((x) => x.key === selPupil);
    printCard(snapshot(g, c, st, p));
  } else if (act === "copyResult" || act === "waResult" || act === "imgResult") {
    const p = c.pupils.find((x) => x.key === selPupil);
    const d = snapshot(g, c, st, p);
    if (act === "imgResult") {
      const label = b.textContent;
      b.textContent = "Making image…";
      b.disabled = true;
      saveImage(d)
        .catch(() => alert("This browser couldn’t make the image. Use Print and choose “Save as PDF” instead."))
        .finally(() => {
          b.textContent = label;
          b.disabled = false;
        });
      return;
    }
    // Open WhatsApp straight away (before any await) so phones don't block the new tab.
    const wa = act === "waResult" ? window.open("", "_blank") : null;
    linkFor(d).then(async (link) => {
      if (wa) {
        wa.location.href = `https://wa.me/?text=${encodeURIComponent(whatsappText(d, link))}`;
        return;
      }
      await copyText(link);
      b.textContent = "Copied ✓";
      setTimeout(() => (b.textContent = "Copy link"), 1800);
    });
  } else if (act === "allLinks") {
    const label = b.textContent;
    b.textContent = "Making links…";
    Promise.all(
      c.pupils.filter((p) => p.taken).map(async (p) => `${p.name}: ${await linkFor(snapshot(g, c, st, p))}`),
    ).then(async (lines) => {
      await copyText(lines.join("\n\n"));
      b.textContent = `Copied ${lines.length} links ✓`;
      setTimeout(() => (b.textContent = label), 2200);
    });
  } else if (act === "printAll") {
    $("printArea").innerHTML = c.pupils
      .filter((p) => p.taken)
      .map((p) => reportHTML(g, c, st, p))
      .join("");
    printNow(`${g.className} ${g.term} ${g.session} report cards`);
  } else if (act === "printBroadsheet") {
    $("printArea").innerHTML = broadsheetHTML(g, c);
    printNow(`${g.className} ${g.term} broadsheet`);
  } else if (act === "csv") {
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["S/N", "Name", ...c.subjects.map((s) => `${s.name} (${s.maxTotal})`), "Total", "Average %", "Grade", "Position"];
    const rows = c.pupils.map((p, i) => [
      i + 1,
      p.name,
      ...p.results.map((r) => (r.scored ? fmt(r.row.total) : "")),
      p.taken ? fmt(p.total) : "",
      p.average == null ? "" : fmt(p.average),
      p.grade,
      p.position ? ordinal(p.position) : "",
    ]);
    download(
      `${slug(g.className)}-${slug(g.term)}-broadsheet.csv`,
      "﻿" + [head, ...rows].map((l) => l.map(cell).join(",")).join("\r\n"),
      "text/csv",
    );
  }
});

root.addEventListener("input", (e) => {
  const t = e.target;
  const cur = current();
  if (!cur) return;
  if (t.dataset.setting) {
    cur.st[t.dataset.setting] = t.value;
    saveSettings();
    refreshPaper(cur);
  } else if (t.dataset.comment) {
    cur.st[t.dataset.comment][selPupil] = t.value;
    saveSettings();
    refreshPaper(cur);
  }
});

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = Object.assign(document.createElement("textarea"), { value: text });
    document.body.append(t);
    t.select();
    document.execCommand?.("copy");
    t.remove();
  }
}

// Re-draw only the report preview so the field being typed in keeps focus.
function refreshPaper({ g, c, st }) {
  const paper = root.querySelector(".paper");
  const p = c.pupils.find((x) => x.key === selPupil);
  if (paper && p) paper.innerHTML = reportHTML(g, c, st, p);
}

root.addEventListener("change", async (e) => {
  if (e.target.id !== "rcUpload") return;
  const files = [...(e.target.files ?? [])];
  e.target.value = "";
  if (files.length) await importFiles(files);
});

document.addEventListener("sheets-changed", () => !$("reports").hidden && render());
document.addEventListener("view", (e) => e.detail === "reports" && render());
if (!$("reports").hidden) render();
