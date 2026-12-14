// One pupil's report card: a plain snapshot of their results, the card's layout (used for
// the on-screen preview, printing, the saved image and the parent's link, so a restyle
// here changes all four), saving it as an image, and the page a parent sees when they
// open a result link.

import { esc, ordinal, fmt, printHeader, gradeKey, printNow, slug } from "./scores.js";
import { autoComment } from "./compile.js";
import { resultLink, decodeResult, resultHash } from "./share.js";

const $ = (id) => document.getElementById(id);

// Everything the card shows, with nothing that needs the rest of the class. Short keys keep
// the link small.
export function snapshot(g, c, st, p) {
  return {
    v: 1,
    school: g.school || "Primpac School",
    className: g.className,
    term: g.term,
    session: g.session,
    name: p.name,
    position: p.position ?? null,
    ranked: c.ranked,
    average: p.average == null ? null : Math.round(p.average * 10) / 10,
    grade: p.grade || "",
    total: p.taken ? Math.round(p.total * 10) / 10 : null,
    max: p.max,
    taken: p.taken,
    classAverage: c.classAverage == null ? null : Math.round(c.classAverage * 10) / 10,
    columns: c.columns.map((col) => col.name),
    rows: p.results.map((r) =>
      r.scored
        ? {
            s: r.subject,
            c: r.cells.map((v) => (v === undefined ? "" : (v ?? ""))),
            t: Math.round(r.row.total * 10) / 10,
            m: r.maxTotal,
            g: r.row.grade,
            p: r.row.position ?? null,
            r: r.row.remark,
          }
        : { s: r.subject, none: 1 },
    ),
    tc: st.teacherComments[p.key] ?? autoComment(p.average),
    hc: st.headComments[p.key] ?? "",
    ht: st.headTeacher || "",
    nt: st.nextTerm || "",
  };
}

const pct = (v) => (v == null ? "–" : `${fmt(v)}%`);

export function reportHTML(d) {
  const cols = d.columns;
  return `<article class="p-report">
    ${printHeader(d.school, `${esc(d.term)} Report Sheet · ${esc(d.session)} Session`)}
    <table class="p-meta">
      <tr><th>Name</th><td colspan="3"><b>${esc(d.name)}</b></td><th>Class</th><td>${esc(d.className)}</td></tr>
      <tr><th>Position</th><td><b>${d.position ? `${ordinal(d.position)} of ${d.ranked}` : "–"}</b></td>
          <th>Average</th><td><b>${pct(d.average)}</b></td>
          <th>Grade</th><td><b>${esc(d.grade) || "–"}</b></td></tr>
      <tr><th>Total marks</th><td>${d.taken ? `${fmt(d.total)} of ${d.max}` : "–"}</td>
          <th>Class average</th><td>${pct(d.classAverage)}</td>
          <th>Subjects</th><td>${d.taken}</td></tr>
    </table>
    <table class="p-table">
      <thead><tr>
        <th class="l">Subject</th>
        ${cols.map((name) => `<th>${esc(name)}</th>`).join("")}
        <th>Total</th><th>Grade</th><th>Subject<br />position</th><th class="l">Remark</th>
      </tr></thead>
      <tbody>${d.rows
        .map((r) => {
          if (r.none) return `<tr><td class="l">${esc(r.s)}</td><td colspan="${cols.length + 4}" class="l muted">No score recorded</td></tr>`;
          return `<tr>
            <td class="l"><b>${esc(r.s)}</b></td>
            ${r.c.map((v) => `<td>${esc(String(v))}</td>`).join("")}
            <td><b>${fmt(r.t)}</b>${r.m !== 100 ? `<small>/${r.m}</small>` : ""}</td>
            <td>${esc(r.g)}</td>
            <td>${r.p ? ordinal(r.p) : ""}</td>
            <td class="l">${esc(r.r)}</td>
          </tr>`;
        })
        .join("")}</tbody>
    </table>
    ${gradeKey()}
    <div class="p-comments">
      <div><span class="p-label">Class teacher’s comment</span><p class="p-line">${esc(d.tc)}</p><div class="p-sigline">Signature &amp; date</div></div>
      <div><span class="p-label">Head teacher’s comment${d.ht ? ` (${esc(d.ht)})` : ""}</span><p class="p-line">${esc(d.hc)}</p><div class="p-sigline">Signature, stamp &amp; date</div></div>
    </div>
    <p class="p-next"><b>Next term begins:</b> ${d.nt ? esc(d.nt) : "____________________"}</p>
  </article>`;
}

export const fileName = (d) => `${slug(d.name)}-${slug(d.className)}-${slug(d.term)}-result`;

// ---------------- Image ----------------
// Draw the card off-screen at A4 width and turn it into a PNG.
async function renderPNG(d) {
  const { default: html2canvas } = await import("html2canvas");
  await document.fonts?.ready;
  const host = document.createElement("div");
  host.className = "img-host paper";
  host.innerHTML = reportHTML(d);
  document.body.append(host);
  try {
    const canvas = await html2canvas(host, { scale: 2, backgroundColor: "#ffffff", logging: false });
    return await new Promise((res) => canvas.toBlob(res, "image/png"));
  } finally {
    host.remove();
  }
}

// On phones this opens the share sheet (WhatsApp, Gallery…); elsewhere it downloads.
export async function saveImage(d, { share = true } = {}) {
  const blob = await renderPNG(d);
  if (!blob) throw new Error("Couldn’t make the image.");
  const file = new File([blob], `${fileName(d)}.png`, { type: "image/png" });
  if (share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `${d.name}: ${d.term} result` });
      return "shared";
    } catch (err) {
      if (err?.name === "AbortError") return "cancelled";
    }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: file.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return "saved";
}

export const linkFor = (d) => resultLink(d);
export const whatsappText = (d, link) => `${d.name}'s ${d.term} result (${d.className}, ${d.session}): ${link}`;

export function printCard(d) {
  $("printArea").innerHTML = reportHTML(d);
  printNow(`${d.name} - ${d.className} ${d.term} result`);
}

// ---------------- The parent's page (#r=…) ----------------
const view = $("resultView");
let shown = null;

async function openFromHash() {
  const data = resultHash(location.hash);
  if (!data) {
    if (document.body.classList.contains("viewing-result")) closeView();
    return;
  }
  document.body.classList.add("viewing-result");
  view.hidden = false;
  try {
    shown = await decodeResult(data);
    $("rvTitle").textContent = `${shown.name} · ${shown.className}`;
    $("rvSub").textContent = `${shown.term} · ${shown.session}`;
    $("rvPaper").innerHTML = reportHTML(shown);
    document.title = `${shown.name} - ${shown.term} result`;
    fitPaper();
  } catch {
    shown = null;
    $("rvTitle").textContent = "This result link can’t be opened";
    $("rvSub").textContent = "Part of it may have been cut off when it was copied. Ask the school to send it again.";
    $("rvPaper").innerHTML = "";
  }
}

function closeView() {
  document.body.classList.remove("viewing-result");
  view.hidden = true;
  shown = null;
  document.title = "Primpac Question Board";
}

// Shrink the A4 card to fit a phone screen without changing its layout.
function fitPaper() {
  const wrap = $("rvPaperWrap");
  const paper = $("rvPaper");
  paper.style.transform = "";
  wrap.style.height = "";
  const scale = Math.min(1, (wrap.clientWidth - 2) / paper.offsetWidth);
  paper.style.transform = scale < 1 ? `scale(${scale})` : "";
  wrap.style.height = scale < 1 ? `${paper.offsetHeight * scale}px` : "";
}

view.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-rv]");
  if (!b || !shown) return;
  if (b.dataset.rv === "print") printCard(shown);
  if (b.dataset.rv === "image") {
    const label = b.textContent;
    b.textContent = "Making image…";
    b.disabled = true;
    try {
      await saveImage(shown);
    } catch {
      alert("This browser couldn’t make the image. Use Print and choose “Save as PDF” instead.");
    }
    b.textContent = label;
    b.disabled = false;
  }
});
$("rvBack").addEventListener("click", () => {
  closeView();
  location.hash = "#reports";
});

window.addEventListener("hashchange", openFromHash);
window.addEventListener("resize", () => shown && fitPaper());
openFromHash();
