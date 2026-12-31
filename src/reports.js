// Report Cards: gathers every subject sheet for one class, term and session, matches students
// across subjects by name, and builds a report card per student plus a class broadsheet.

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
  sheetsEdited,
} from "./scores.js";
import { nameKey, subjectKey, classKey } from "./compile.js";
import { likelySame } from "./intake.js";
import { groups as groupSheets, compile, autoComment, principalComment } from "./compile.js";
import { guessSex } from "./names.js";
import {
  snapshot,
  reportHTML as cardHTML,
  saveImage,
  linkFor,
  keepSentLinks,
  whatsappText,
  printCard,
  AFFECTIVE,
  PSYCHOMOTOR,
} from "./report-card.js";

// Making a link failed for a student who already has one: nothing was handed out instead.
const linkFailed = (err) => {
  console.warn(err);
  if (err?.message !== "needcode" && err?.message !== "code")
    alert("Couldn’t update the result links just now. Check the internet and try again. Every student keeps the link they already have.");
};

const groups = () => groupSheets(getSheets());
const SCHOOL = "school";
// "JSS 1" and "SSS 2A" sort as people expect.
const byClass = (a, b) => a.className.localeCompare(b.className, undefined, { numeric: true, sensitivity: "base" });
// JSS, SSS, Primary…: classes in one section usually take the same subjects.
const section = (className) => className.trim().toLowerCase().match(/^[a-z .]*/)[0].replace(/[^a-z]/g, "") || "other";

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
  const st = settings[key];
  st.daysOpened ??= "";
  st.sex ??= {};
  st.present ??= {};
  st.traits ??= {};
  return st;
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
  if (selKey !== SCHOOL || gs.length < 2) if (!gs.some((g) => g.key === selKey)) selKey = gs.length > 1 ? SCHOOL : (gs[0]?.key ?? null);
  const group = gs.find((g) => g.key === selKey);
  const school = selKey === SCHOOL;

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
        gs.length > 1
          ? `<li><button type="button" class="sheet-item school${school ? " on" : ""}" data-group="${SCHOOL}">
              <span class="sheet-item-title">Whole school</span>
              <span class="mono small">${gs.length} classes · every student’s result</span>
            </button></li>`
          : ""
      }${
        gs.length
          ? [...gs].sort(byClass)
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
        <p class="mono small">Sheets are grouped by class, term and session, so make sure every teacher types the class the same way (e.g. “JSS 1”).</p>
      </div>
    </aside>
    <div class="sc-editor">${school ? schoolView(gs) : group ? groupView(group) : emptyView()}</div>`;
}

// Students whose sex can't be told from their given names (Victory, Favour, Blessed…), with
// one-tap buttons. Everyone else is filled in automatically.
function sexAsk(list) {
  const unsure = list.filter(({ st, p }) => !st.sex[p.key] && !guessSex(p.name));
  if (!unsure.length) return "";
  return `<div class="rc-sex">
    <p><b>Boy or girl?</b> Sex is filled in from first names, but these could be either. Tap to set:</p>
    <ul>${unsure
      .map(
        ({ g, p }) => `<li><span>${esc(p.name)}${list.some((x) => x.g !== g) ? ` <span class="mono small muted">${esc(g.className)}</span>` : ""}</span>
          <button type="button" class="mini" data-act="setSex" data-gk="${esc(g.key)}" data-pk="${esc(p.key)}" data-sex="Male">Male</button>
          <button type="button" class="mini" data-act="setSex" data-gk="${esc(g.key)}" data-pk="${esc(p.key)}" data-sex="Female">Female</button></li>`,
      )
      .join("")}</ul>
  </div>`;
}

// ---------------- Whole school ----------------
let schoolTerm = null; // "term|session" shown on the whole-school page

function schoolData(gs) {
  const terms = [...new Map(gs.map((g) => [`${g.term}|${(g.session || "").trim()}`, g])).keys()];
  if (!terms.includes(schoolTerm)) schoolTerm = terms[0];
  const classes = gs
    .filter((g) => `${g.term}|${(g.session || "").trim()}` === schoolTerm)
    .sort(byClass)
    .map((g) => ({ g, c: compile(g), st: groupSettings(g.key) }));
  // Subjects other classes in the same section have, that this class doesn't yet.
  const bySection = new Map();
  for (const x of classes) {
    const k = section(x.g.className);
    if (!bySection.has(k)) bySection.set(k, new Map());
    for (const sub of x.c.subjects) if (!bySection.get(k).has(subjectKey(sub.name))) bySection.get(k).set(subjectKey(sub.name), sub.name);
  }
  const notTaken = (settings._notTaken ??= {});
  for (const x of classes) {
    const have = new Set(x.c.subjects.map((sub) => subjectKey(sub.name)));
    x.notYet = [...bySection.get(section(x.g.className))]
      .filter(([k]) => !have.has(k) && !notTaken[`${classKey(x.g.className)}|${k}`])
      .map(([k, n]) => ({ k, n }));
    x.same = likelySame(x.c.pupils);
  }
  return { terms, classes };
}

function schoolView(gs) {
  const { terms, classes } = schoolData(gs);
  const pupils = classes.reduce((n, x) => n + x.c.ranked, 0);
  const notYet = classes.filter((x) => x.notYet.length);
  const clashes = classes.reduce((n, x) => n + x.same.length, 0);
  const [term, session] = schoolTerm.split("|");
  return `
    <div class="sc-card">
      <div class="sc-card-head">
        <h2>Whole school <span class="muted">· ${esc(term)} ${esc(session)}</span></h2>
        ${
          terms.length > 1
            ? `<select class="rc-term" data-act="schoolTerm" aria-label="Term">${terms
                .map((t) => `<option value="${esc(t)}"${t === schoolTerm ? " selected" : ""}>${esc(t.replace("|", " · "))}</option>`)
                .join("")}</select>`
            : ""
        }
      </div>
      <p class="rc-school-lede">${classes.length} classes · <b>${pupils} students with results</b>. Each student has their own report card: find them below or open their class.</p>
      <label class="field rc-find"><span class="mono small">Find a student</span>
        <input id="rcFind" type="search" placeholder="Type a name, e.g. Pacific" autocomplete="off" /></label>
      <div id="rcFound" class="rc-found"></div>
      ${sexAsk(classes.flatMap((x) => x.c.pupils.map((p) => ({ g: x.g, st: x.st, p }))))}
      ${
        notYet.length || clashes
          ? `<div class="rc-warn">${
              notYet.length
                ? `<div><b>Sheets that may be missing</b> (other classes in the same section have them):<ul class="gap-list">${notYet
                    .map(
                      (x) =>
                        `<li><b>${esc(x.g.className)}</b>: ${x.notYet
                          .map((m) => `${esc(m.n)} <button type="button" class="mini" data-act="notTaken" data-nt="${esc(`${classKey(x.g.className)}|${m.k}`)}" title="This class doesn’t take ${esc(m.n)}">not taken</button>`)
                          .join(" ")}</li>`,
                    )
                    .join("")}</ul></div>`
                : ""
            }${
              clashes
                ? `<div><b>${clashes} name${clashes === 1 ? " is" : "s are"} spelt two ways</b> on different subject sheets. Open the class to join them up.</div>`
                : ""
            }</div>`
          : ""
      }
    </div>

    <div class="sc-card sc-table-card">
      <div class="table-scroll">
        <table class="score-table rc-school">
          <thead><tr>
            <th class="name">Class</th><th class="calc">Students</th><th class="calc">Subjects</th>
            <th class="calc">Class average</th><th class="name">Top student</th><th class="name">To check</th><th></th>
          </tr></thead>
          <tbody>${classes
            .map((x) => {
              const top = x.c.pupils.filter((p) => p.position === 1);
              const check = [
                x.notYet.length ? `${x.notYet.length} subject${x.notYet.length === 1 ? "" : "s"} not in` : "",
                x.same.length ? `${x.same.length} spelling${x.same.length === 1 ? "" : "s"}` : "",
                x.c.duplicates.length ? `${x.c.duplicates.length} sent twice` : "",
              ].filter(Boolean);
              return `<tr>
                <td class="name"><button type="button" class="pupil-link" data-group="${esc(x.g.key)}"><b>${esc(x.g.className)}</b></button></td>
                <td class="calc">${x.c.ranked}</td>
                <td class="calc">${x.c.subjects.length}</td>
                <td class="calc">${x.c.classAverage == null ? "–" : `${fmt(x.c.classAverage)}%`}</td>
                <td class="name">${top.map((p) => esc(p.name)).join(", ") || "–"}</td>
                <td class="name ${check.length ? "warn" : "ok"}">${check.join(" · ") || "✓"}</td>
                <td><button type="button" class="mini" data-group="${esc(x.g.key)}">Open</button></td>
              </tr>`;
            })
            .join("")}</tbody>
        </table>
      </div>
    </div>

    <div class="sc-card sc-foot">
      <p class="rc-foot-note">Every report card prints on its own A4 page, class by class. Links are copied with the class as a heading, ready to send to each parent.</p>
      <div class="print-row">
        <button type="button" class="link-btn" data-act="schoolLinks" ${pupils ? "" : "disabled"}>Copy every result link</button>
        <div class="glass-button-wrap print-btn">
          <button type="button" class="glass-button" data-act="schoolPrint" ${pupils ? "" : "disabled"}>
            <span class="glass-button-text">Print all ${pupils} report cards</span>
          </button>
          <div class="glass-button-shadow"></div>
        </div>
      </div>
      <details class="rc-keep">
        <summary>Already sent links to parents? Keep those same links</summary>
        <p class="rc-foot-note">Paste the links you sent (as copied, with the class headings). Each student is tied to the link their parent already has, and the next “Copy every result link” updates those links instead of making new ones.</p>
        <textarea id="rcKeep" rows="5" placeholder="Pacific Pleasance: https://…/pacific-pleasance-319398"></textarea>
        <div class="print-row">
          <button type="button" class="link-btn" data-act="schoolKeep">Keep these links</button>
          <span id="rcKeepMsg" class="rc-foot-note"></span>
        </div>
      </details>
    </div>`;
}

function findPupils(q) {
  const out = $("rcFound");
  if (!out) return;
  const k = q.trim().toLowerCase();
  if (k.length < 2) return (out.innerHTML = "");
  const hits = [];
  for (const x of schoolData(groups()).classes)
    for (const p of x.c.pupils) if (p.name.toLowerCase().includes(k)) hits.push({ x, p });
  out.innerHTML = hits.length
    ? hits
        .slice(0, 30)
        .map(
          ({ x, p }) => `<button type="button" class="rc-hit" data-find="${esc(x.g.key)}" data-pupil-key="${esc(p.key)}">
            <b>${esc(p.name)}</b><span class="mono small">${esc(x.g.className)} · ${p.average == null ? "no scores" : `${fmt(p.average)}% · ${p.position ? ordinal(p.position) : ""}`}</span></button>`,
        )
        .join("")
    : `<p class="mono small muted">No student called “${esc(q.trim())}”.</p>`;
}

function emptyView() {
  return `<div class="sc-empty">
    <h2>Put a class’s report cards together</h2>
    <ol class="how">
      <li><b>Each subject teacher</b> fills a score sheet for the class in <a href="#scores">Score Sheets</a>, clicks <b>Send sheet ↗</b> and sends you the link on WhatsApp, SMS or email.</li>
      <li><b>You open the link</b> and the sheet is added here, or paste all the links into <b>Paste sheet links</b> at once. Sheet files work too.</li>
      <li><b>Report cards appear</b> for every student with all subjects, totals, average and position. Print them all at once.</li>
    </ol>
  </div>`;
}

function groupView(g) {
  const c = compile(g);
  const st = groupSettings(g.key);
  const same = new Set(likelySame(c.pupils).flat().map((p) => p.key));
  // SSS students choose their subjects, so a subject without a score is normal there; in JSS
  // everyone takes everything, so a gap usually means a misspelt name or a missing score.
  const electives = section(g.className).startsWith("s");
  const gaps = electives ? [] : c.pupils.filter((p) => p.missing.length && !same.has(p.key));

  const warnings = [
    ...c.duplicates.map((s) => `${esc(s)} was uploaded more than once; using the newest copy.`),
    ...likelySame(c.pupils).map(
      ([keep, other]) => `<span><b>${esc(keep.name)}</b> and <b>${esc(other.name)}</b> look like the same student (never in the same subject).</span>
        <button type="button" class="mini" data-act="merge" data-keep="${esc(keep.key)}" data-other="${esc(other.key)}">Join as ${esc(keep.name)}</button>`,
    ),
    ...(gaps.length
      ? [
          `${gaps.length} student${gaps.length === 1 ? " is" : "s are"} missing scores in some subjects. Usually the name is spelt differently on one sheet; fix it in Score Sheets.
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
          (s) => `<span class="subject-chip"><b>${esc(s.name)}</b><span class="mono small">${s.byName.size} students${s.teacher ? ` · ${esc(s.teacher)}` : ""}</span></span>`,
        )
        .join("")}</div>
      ${warnings.length ? `<div class="rc-warn">${warnings.map((w) => `<div>${w}</div>`).join("")}</div>` : ""}
      ${sexAsk(c.pupils.map((p) => ({ g, st, p })))}
      <div class="meta-grid rc-settings">
        <label class="field"><span class="mono small">Next term begins</span><input data-setting="nextTerm" value="${esc(st.nextTerm)}" placeholder="e.g. Monday 12 January 2027" /></label>
        <label class="field"><span class="mono small">Principal</span><input data-setting="headTeacher" value="${esc(st.headTeacher)}" placeholder="Name (optional)" /></label>
      </div>
    </div>

    <div class="sc-card sc-table-card">
      <div class="table-scroll">
        <table class="score-table broadsheet">
          <thead><tr>
            <th class="num">S/N</th><th class="name">Student</th>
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
      <p class="mono small table-hint">${c.pupils.length} students · ${c.subjects.length} subjects · class average ${c.classAverage == null ? "–" : `${fmt(c.classAverage)}%`}. Click a student to see and edit their report card.</p>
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
        <button type="button" class="mini" data-act="prevPupil" aria-label="Previous student">← Prev</button>
        <button type="button" class="mini" data-act="nextPupil" aria-label="Next student">Next →</button>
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
      <label class="field"><span class="mono small">Principal’s comment</span>
        <textarea data-comment="headComments" rows="2">${esc(st.headComments[p.key] ?? principalComment(p))}</textarea></label>
      <label class="field"><span class="mono small">Sex</span>
        <select data-comment="sex">${["", "Male", "Female"].map((v) => `<option value="${v}"${(st.sex[p.key] ?? "") === v ? " selected" : ""}>${v || `Auto${guessSex(p.name) ? ` (${guessSex(p.name)})` : " (not sure)"}`}</option>`).join("")}</select></label>
    </div>
    <details class="rc-extra"${(st.traits[p.key] ?? []).some(Boolean) ? " open" : ""}>
      <summary>Behaviour &amp; skills grades <span class="mono small muted">optional · A excellent … E no regard</span></summary>
      <div class="rc-traits-form">${[...AFFECTIVE, ...PSYCHOMOTOR]
        .map((name, i) => {
          const v = st.traits[p.key]?.[i] ?? "";
          return `<label>${esc(name)}<select data-trait="${i}">${["", "A", "B", "C", "D", "E"].map((x) => `<option${x === v ? " selected" : ""} value="${x}">${x || "–"}</option>`).join("")}</select></label>`;
        })
        .join("")}</div>
    </details>
    <div class="paper">${reportHTML(g, c, st, p)}</div>
  </div>`;
}

const reportHTML = (g, c, st, p) => cardHTML(snapshot(g, c, st, p));

function broadsheetHTML(g, c) {
  return `<article class="p-broadsheet">
    ${printHeader(g.school, `Broadsheet · ${esc(g.className)} · ${esc(g.term)} ${esc(g.session)}`)}
    <table class="p-table">
      <thead><tr>
        <th>S/N</th><th class="l">Student’s name</th>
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
  const hit = e.target.closest("[data-find]");
  if (hit) {
    select(hit.dataset.find);
    selPupil = hit.dataset.pupilKey;
    render();
    $("rcPupil")?.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const b = e.target.closest("[data-act]");
  if (!b) return;
  if (b.dataset.act === "addLinks") {
    const box = $("rcLinks");
    importLinks(box.value).then((r) => {
      if (r && (r.added.length || r.updated.length || r.older.length)) box.value = "";
    });
    return;
  }
  if (b.dataset.act === "schoolLinks" || b.dataset.act === "schoolPrint") return schoolAction(b);
  if (b.dataset.act === "schoolKeep") {
    const box = $("rcKeep");
    const students = schoolData(groups()).classes.flatMap((x) =>
      x.c.pupils.map((p) => ({ className: x.g.className, name: p.name, ref: `${x.g.key}|${p.key}` })),
    );
    const { kept, unknown } = keepSentLinks(box.value, students);
    $("rcKeepMsg").textContent = kept.length
      ? `Kept ${kept.length} link${kept.length === 1 ? "" : "s"}. Now tap “Copy every result link”: those same links will show the new scores.` +
        (unknown.length ? ` Not matched: ${unknown.join(", ")}.` : "")
      : "No links found. Paste lines like “Pacific Pleasance: https://…/pacific-pleasance-319398”.";
    if (kept.length) box.value = "";
    return;
  }
  if (b.dataset.act === "setSex") {
    groupSettings(b.dataset.gk).sex[b.dataset.pk] = b.dataset.sex;
    saveSettings();
    return render();
  }
  if (b.dataset.act === "notTaken") {
    (settings._notTaken ??= {})[b.dataset.nt] = true;
    saveSettings();
    return render();
  }
  const cur = current();
  if (!cur) return;
  const { g, c, st } = cur;
  const act = b.dataset.act;

  if (act === "merge") {
    const keep = c.pupils.find((p) => p.key === b.dataset.keep);
    // A sheet may list both spellings (one usually blank): fold the scores into one row.
    for (const sh of g.sheets) {
      const other = sh.students.find((x) => nameKey(x.name) === b.dataset.other);
      if (!other) continue;
      const mine = sh.students.find((x) => nameKey(x.name) === keep.key);
      if (!mine) {
        other.name = keep.name;
        continue;
      }
      for (const [col, v] of Object.entries(other.scores)) if (v != null && v !== "" && (mine.scores[col] == null || mine.scores[col] === "")) mine.scores[col] = v;
      sh.students.splice(sh.students.indexOf(other), 1);
      sh.updated = Date.now();
    }
    for (const k of ["teacherComments", "headComments", "sex", "present", "traits"]) delete st[k][b.dataset.other];
    saveSettings();
    sheetsEdited();
    return;
  }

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
    linkFor(d, `${g.key}|${p.key}`).then(async (link) => {
      if (wa) {
        wa.location.href = `https://wa.me/?text=${encodeURIComponent(whatsappText(d, link))}`;
        return;
      }
      await copyText(link);
      b.textContent = "Copied ✓";
      setTimeout(() => (b.textContent = "Copy link"), 1800);
    }).catch((err) => {
      wa?.close();
      linkFailed(err);
    });
  } else if (act === "allLinks") {
    const label = b.textContent;
    b.textContent = "Making links…";
    Promise.all(
      c.pupils.filter((p) => p.taken).map(async (p) => `${p.name}: ${await linkFor(snapshot(g, c, st, p), `${g.key}|${p.key}`)}`),
    ).then(async (lines) => {
      await copyText(lines.join("\n\n"));
      b.textContent = `Copied ${lines.length} links ✓`;
      setTimeout(() => (b.textContent = label), 2200);
    }).catch((err) => {
      b.textContent = label;
      linkFailed(err);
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

async function schoolAction(b) {
  const { classes } = schoolData(groups());
  const label = b.innerHTML;
  if (b.dataset.act === "schoolPrint") {
    $("printArea").innerHTML = classes
      .flatMap((x) => x.c.pupils.filter((p) => p.taken).map((p) => reportHTML(x.g, x.c, x.st, p)))
      .join("");
    const [term, session] = schoolTerm.split("|");
    return printNow(`Report cards ${term} ${session}`);
  }
  b.textContent = "Making links…";
  b.disabled = true;
  const blocks = [];
  let n = 0;
  try {
    for (const x of classes) {
      const lines = await Promise.all(
        x.c.pupils.filter((p) => p.taken).map(async (p) => `${p.name}: ${await linkFor(snapshot(x.g, x.c, x.st, p), `${x.g.key}|${p.key}`)}`),
      );
      n += lines.length;
      if (lines.length) blocks.push(`*${x.g.className}*\n\n${lines.join("\n\n")}`);
    }
  } catch (err) {
    b.innerHTML = label;
    b.disabled = false;
    return linkFailed(err);
  }
  await copyText(blocks.join("\n\n\n"));
  b.textContent = `Copied ${n} links ✓`;
  setTimeout(() => {
    b.innerHTML = label;
    b.disabled = false;
  }, 2200);
}

root.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "rcFind") return findPupils(t.value);
  if (t.dataset.trait) {
    const cur = current();
    if (!cur) return;
    const list = (cur.st.traits[selPupil] ??= []);
    list[Number(t.dataset.trait)] = t.value;
    saveSettings();
    return refreshPaper(cur);
  }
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
  if (e.target.dataset.act === "schoolTerm") {
    schoolTerm = e.target.value;
    return render();
  }
  if (e.target.id !== "rcUpload") return;
  const files = [...(e.target.files ?? [])];
  e.target.value = "";
  if (files.length) await importFiles(files);
});

document.addEventListener("sheets-changed", () => !$("reports").hidden && render());
document.addEventListener("view", (e) => e.detail === "reports" && render());
if (!$("reports").hidden) render();
