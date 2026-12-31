// One student's report card: a plain snapshot of their results, the card's layout (used for
// the on-screen preview, printing, the saved image and the parent's link, so a restyle
// here changes all four), saving it as an image, and the page a parent sees when they
// open a result link.

import { esc, ordinal, fmt, printNow, slug, GRADES, getSheets } from "./scores.js";
import { SCHOOL } from "./crest.js";
import { autoComment, principalComment } from "./compile.js";
import { guessSex } from "./names.js";
import { resultLink, decodeResult, resultHash } from "./share.js";

const $ = (id) => document.getElementById(id);

// Behaviour and skills, as on the school's report sheets, graded A–E.
export const AFFECTIVE = [
  "Punctuality",
  "Attendance in class",
  "Neatness",
  "Relationship with others",
  "Sense of responsibility",
  "Obedience",
  "Attentiveness",
  "Reliability",
  "Self control",
  "Spirit of co-operation",
  "Initiative",
  "Honesty",
];
export const PSYCHOMOTOR = ["Communication", "Handling of tools", "Handwriting", "Sports & games", "Manual skills"];
export const TRAIT_KEY = [
  ["A", "Excellent"],
  ["B", "High level"],
  ["C", "Fair"],
  ["D", "Low"],
  ["E", "No regard"],
];

// Everything the card shows, with nothing that needs the rest of the class. Short keys keep
// the link small.
export function snapshot(g, c, st, p) {
  const k = p.key;
  const traits = st.traits?.[k] ?? [];
  return {
    v: 2,
    school: g.school || SCHOOL.name,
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
    cm: c.columns.map((col) => col.max ?? null),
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
    tc: st.teacherComments[k] ?? autoComment(p.average),
    hc: st.headComments[k] ?? principalComment(p),
    ht: st.headTeacher || "",
    nt: st.nextTerm || "",
    sx: st.sex?.[k] || guessSex(p.name),
    tr: traits.some(Boolean) ? [...AFFECTIVE, ...PSYCHOMOTOR].map((_, i) => traits[i] || "-").join("") : "",
  };
}

const pct = (v) => (v == null ? "–" : `${fmt(v)}%`);
const level = (className) => (/^\s*j/i.test(className) ? ["J.S.S", "Junior"] : /^\s*s/i.test(className) ? ["S.S.S", "Senior"] : ["", ""]);
// "First Term" -> "1st Term" for the total column, as on the school's sheets.
const short = (term) => String(term).replace(/^First/i, "1st").replace(/^Second/i, "2nd").replace(/^Third/i, "3rd");

function traitsHTML(d) {
  if (!d.tr) return "";
  const list = (names, from) =>
    names.map((n, i) => `<tr><td>${esc(n)}</td><td class="g">${esc(d.tr[from + i] === "-" ? "" : d.tr[from + i])}</td></tr>`).join("");
  return `<div class="rcd-traits">
    <table><thead><tr><th>Behaviour</th><th class="g">Grade</th></tr></thead><tbody>${list(AFFECTIVE, 0)}</tbody></table>
    <div>
      <table><thead><tr><th>Skills</th><th class="g">Grade</th></tr></thead><tbody>${list(PSYCHOMOTOR, AFFECTIVE.length)}</tbody></table>
      <p class="rcd-tkey">${TRAIT_KEY.map(([l, t]) => `<b>${l}</b> ${t}`).join(" · ")}</p>
    </div>
  </div>`;
}

export function reportHTML(d) {
  const cols = d.columns;
  const [badge, stage] = level(d.className);
  const colHead = (name, i) => {
    const label = /^c\.?\s?a\.?$/i.test(name) || /continuous/i.test(name) ? "C.A." : name;
    return `<th>${esc(label)}${d.cm?.[i] ? `<small>${d.cm[i]}%</small>` : ""}</th>`;
  };
  return `<article class="p-report rcd">
    <header class="rcd-head">
      <div class="rcd-school">
        <h1>${esc(SCHOOL.name)}</h1>
        <p>${esc(SCHOOL.address)}</p>
        <p class="rcd-motto">“${esc(SCHOOL.motto)}”</p>
      </div>
      <div class="rcd-badge">${badge ? `<b>${badge}</b>` : ""}<span>${esc(d.term)}</span><span>${esc(d.session)}</span></div>
    </header>
    <div class="rcd-title">Continuous Assessment Report${stage ? ` · ${stage} Secondary School` : ""}</div>

    <section class="rcd-pupil">
      <div class="wide"><span>Name (surname first)</span><b>${esc(d.name)}</b></div>
      <div><span>Class</span><b>${esc(d.className)}</b></div>
      <div><span>Sex</span><b>${esc(d.sx) || "–"}</b></div>
    </section>

    <section class="rcd-stats">
      <div><span>Total score</span><b>${d.taken ? fmt(d.total) : "–"}</b><small>${d.taken ? `out of ${d.max}` : ""}</small></div>
      <div><span>Average</span><b>${pct(d.average)}</b><small>class: ${pct(d.classAverage)}</small></div>
      <div class="hi"><span>Grade</span><b>${esc(d.grade) || "–"}</b><small>${d.taken} subject${d.taken === 1 ? "" : "s"}</small></div>
      <div class="hi"><span>Position</span><b>${d.position ? ordinal(d.position) : "–"}</b><small>${d.position ? `out of ${d.ranked}` : ""}</small></div>
    </section>

    <table class="rcd-table">
      <thead><tr>
        <th class="l">Subjects</th>
        ${cols.map(colHead).join("")}
        <th>${esc(short(d.term))} total<small>100%</small></th><th>Grade</th><th>Pos.</th><th class="l">Teacher’s comment</th>
      </tr></thead>
      <tbody>${d.rows
        .filter((r) => !r.none) // subjects the student doesn't take (SSS electives) are left off
        .map((r) => {
          return `<tr>
            <td class="l">${esc(r.s)}</td>
            ${r.c.map((v) => `<td>${esc(String(v))}</td>`).join("")}
            <td class="t">${fmt(r.t)}${r.m !== 100 ? `<small>/${r.m}</small>` : ""}</td>
            <td class="g" data-g="${esc(r.g)}">${esc(r.g)}</td>
            <td>${r.p ? ordinal(r.p) : ""}</td>
            <td class="l rem">${esc(r.r)}</td>
          </tr>`;
        })
        .join("")}</tbody>
    </table>

    <div class="rcd-key">${GRADES.map(
      (g, i) => `<span data-g="${g.grade}"><b>${g.grade}</b> ${i === 0 ? `${g.min}–100` : `${g.min}–${GRADES[i - 1].min - 1}`} <em>${g.remark}</em></span>`,
    ).join("")}</div>

    ${traitsHTML(d)}

    <section class="rcd-comments">
      <div><span>Class teacher’s comment</span><p>${esc(d.tc) || "&nbsp;"}</p></div>
      <div><span>Principal’s comment${d.ht ? ` · ${esc(d.ht)}` : ""}</span><p>${esc(d.hc) || "&nbsp;"}</p></div>
    </section>

    <footer class="rcd-foot">
      <span><b>Next term begins:</b> ${d.nt ? esc(d.nt) : "________________"}</span>
      <span>${esc(SCHOOL.name)} · ${esc(SCHOOL.address)}</span>
    </footer>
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

// ---------------- Short links ----------------
// primpac-exam.vercel.app/pacific-pleasance-482913: the result is saved online (api/result.js)
// and the link carries only a name and a number. Each student keeps the same link, so sharing
// again after a correction updates what the parent sees. If saving online isn't set up, the
// long link (the result packed into the link itself) is used instead.
const LINKS_KEY = "pq.links";
const store = {
  get(k) {
    try {
      return JSON.parse(localStorage.getItem(k) ?? "null");
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};
let shortOff = false; // saving online failed this session: don't keep trying for every student

async function shortLink(d, ref) {
  const links = store.get(LINKS_KEY) ?? {};
  const mine = links[ref] ?? {};
  const send = () =>
    fetch("/api/result", {
      method: "POST",
      headers: { "content-type": "application/json", "x-primpac-code": localStorage.getItem("pq.photoCode") ?? "" },
      body: JSON.stringify({ data: d, id: mine.id, key: mine.key, claim: mine.claim === true }),
    });
  let res = await send();
  if (res.status === 401) {
    const code = prompt("Enter the school’s code to make result links:");
    if (!code) throw new Error("code");
    localStorage.setItem("pq.photoCode", code.trim());
    res = await send();
  }
  const out = await res.json().catch(() => null);
  if (out?.error === "needcode") {
    alert("To keep the links you already sent, the school code (PRIMPAC_CODE) has to be set on Vercel first.");
    throw new Error("needcode");
  }
  if (!res.ok || !out?.id) throw new Error(out?.error || "store");
  // Read the list again just before saving: links for a whole class are made at the same
  // time, and saving an older copy would wipe the links saved by the others meanwhile.
  const now = store.get(LINKS_KEY) ?? {};
  now[ref] = { id: out.id, key: out.key };
  store.set(LINKS_KEY, now);
  return `${location.origin}/${out.id}`;
}

// Links already sent to parents, pasted back in ("Name: https://…/name-123456", optionally
// under "*JSS 1*" class headings). Each student is tied to the link they already have; the
// next "Copy every result link" updates those same links. `students` lists
// { className, name, ref } for the term on screen.
export function keepSentLinks(text, students) {
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const links = store.get(LINKS_KEY) ?? {};
  let heading = "";
  const kept = [];
  const unknown = [];
  for (const raw of String(text).split("\n")) {
    const line = raw.replace(/[*_]/g, "").trim();
    if (!line) continue;
    const m = line.match(/^(.+?):\s*\S*?\/([a-z0-9]+(?:-[a-z0-9]+)*-\d{6})\/?\s*$/);
    if (!m) {
      if (!/https?:/.test(line)) heading = norm(line);
      continue;
    }
    const name = norm(m[1]);
    let hits = students.filter((s) => norm(s.name) === name);
    if (hits.length > 1 && heading) hits = hits.filter((s) => norm(s.className) === heading);
    if (hits.length !== 1) {
      unknown.push(m[1].trim());
      continue;
    }
    links[hits[0].ref] = { id: m[2], key: "", claim: true };
    kept.push(m[1].trim());
  }
  store.set(LINKS_KEY, links);
  return { kept, unknown };
}

// `ref` names the student (class group + student) so they keep one link.
export async function linkFor(d, ref) {
  const hasLink = ref && store.get(LINKS_KEY)?.[ref]?.id;
  if (ref && (!shortOff || hasLink)) {
    try {
      return await shortLink(d, ref);
    } catch (err) {
      // A student who already has a link must keep it: stop rather than hand out a different one.
      if (err.message === "needcode" || store.get(LINKS_KEY)?.[ref]?.id) throw err;
      if (err.message !== "code") shortOff = true;
      console.warn("Short links unavailable, using a long link:", err.message);
    }
  }
  return resultLink(d);
}
export const whatsappText = (d, link) => `${d.name}'s ${d.term} result (${d.className}, ${d.session}): ${link}`;

export function printCard(d) {
  $("printArea").innerHTML = reportHTML(d);
  printNow(`${d.name} - ${d.className} ${d.term} result`);
}

// ---------------- The parent's page (#r=…) ----------------
const view = $("resultView");
let shown = null;

const SHORT = /^\/([a-z0-9]+(?:-[a-z0-9]+)*-\d{6})\/?$/;

async function loadShort(id) {
  const res = await fetch(`/api/result?id=${encodeURIComponent(id)}`);
  const out = await res.json().catch(() => null);
  if (!res.ok || !out?.data) throw new Error("missing");
  return out.data;
}

async function openFromHash() {
  const data = resultHash(location.hash);
  const short = !data && location.pathname.match(SHORT)?.[1];
  if (!data && !short) {
    if (document.body.classList.contains("viewing-result")) closeView();
    return;
  }
  document.body.classList.add("viewing-result");
  view.hidden = false;
  // Parents only see the result; the way into the school's pages is for teachers on their own device.
  $("rvBack").hidden = !getSheets().length;
  $("rvTitle").textContent = "Opening result…";
  $("rvSub").textContent = "";
  try {
    shown = short ? await loadShort(short) : await decodeResult(data);
    $("rvTitle").textContent = `${shown.name} · ${shown.className}`;
    $("rvSub").textContent = `${shown.term} · ${shown.session}`;
    $("rvPaper").innerHTML = reportHTML(shown);
    document.title = `${shown.name} - ${shown.term} result`;
    fitPaper();
  } catch {
    shown = null;
    $("rvTitle").textContent = "This result link can’t be opened";
    $("rvSub").textContent = short
      ? "Check the link was copied in full, or ask the school to send it again."
      : "Part of it may have been cut off when it was copied. Ask the school to send it again.";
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
  if (location.pathname !== "/") location.href = "/#reports";
  else location.hash = "#reports";
});

window.addEventListener("hashchange", openFromHash);
window.addEventListener("resize", () => shown && fitPaper());
openFromHash();
