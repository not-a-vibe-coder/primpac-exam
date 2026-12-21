// "Read a paper sheet": photograph a handwritten score sheet, have it read on the server
// (api/read-sheet.js), check every row against the paper on screen, then save to sheets.

import { getSheets, getActive, saveFromIntake, newSheet, uid, currentSession, TERMS, esc } from "./scores.js";
import { blocksToDrafts, applyDraft, rowCheck, knownForPhoto, draftSheets, parsePasted } from "./intake.js";

const $ = (id) => document.getElementById(id);
const dialog = $("photoDialog");
const body = $("photoBody");
const CODE_KEY = "pq.photoCode";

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

// State for one round of photos.
let opts = { term: TERMS[0], session: currentSession(), subject: "" };
let photos = []; // { file, url, status: "waiting" | "reading" | "done" | "error", message }
let drafts = []; // { ...draft, photo: index }
let pastedText = "";
let tray = []; // pasted photos waiting on the first screen: { file, url }

function open() {
  const ref = getActive() ?? [...getSheets()].sort((a, b) => b.updated - a.updated)[0];
  opts = { term: ref?.term ?? TERMS[0], session: ref?.session ?? currentSession(), subject: "" };
  for (const p of photos) URL.revokeObjectURL(p.url);
  photos = [];
  drafts = [];
  clearTray();
  pastedText = "";
  renderStart();
  dialog.showModal();
}

const busy = () => photos.some((p) => p.status === "waiting" || p.status === "reading");
const unsaved = () => busy() || drafts.some((d) => d.include);

function close() {
  if (unsaved() && !confirm("Close without saving these scores? Photos still being read will stop.")) return;
  drafts = [];
  photos = [];
  dialog.close();
}
// A whole school's sheets take a while: don't lose them to a stray refresh.
window.addEventListener("beforeunload", (e) => {
  if (dialog.open && unsaved()) e.preventDefault();
});

// ---------------- Step 1: pick photos ----------------
function renderStart() {
  body.innerHTML = `
    <div class="ph-start">
      <p class="ph-lede">Choose every teacher’s sheet at once: all subjects, all classes, JSS and SSS.
      Each class table is read and sorted into its class and subject, every row is checked against the
      total written on the paper, and you check them before anything is saved.</p>
      <div class="ph-opts">
        <label class="field compact"><span class="mono small">Term</span>
          <select id="phTerm">${TERMS.map((t) => `<option${t === opts.term ? " selected" : ""}>${t}</option>`).join("")}</select>
        </label>
        <label class="field compact"><span class="mono small">Session</span>
          <input id="phSession" value="${esc(opts.session)}" />
        </label>
        <label class="field compact"><span class="mono small">Subject (only if the papers don’t say)</span>
          <input id="phSubject" value="${esc(opts.subject)}" placeholder="e.g. Mathematics" />
        </label>
      </div>
      <label class="ph-pick">
        <input type="file" id="phFiles" accept="image/*" multiple hidden />
        <span class="ph-pick-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>
        </span>
        <b>Take or choose photos</b>
        <span class="mono small">One page per photo. Select as many as you like.</span>
      </label>
      <div class="ph-paste">
        <p class="mono small"><b>Or paste them:</b> copy a photo (from WhatsApp, Gallery or a screenshot) and press
        Ctrl+V here (long-press → Paste on a phone). Paste as many as you like, one after the other.</p>
        <div class="ph-tray" contenteditable="true" aria-label="Paste photos here" data-placeholder="Tap here, then paste">${tray
          .map((t, i) => `<figure contenteditable="false"><img src="${t.url}" alt="Pasted photo ${i + 1}" /><button type="button" class="mini" data-a="untray" data-t="${i}" aria-label="Remove">×</button></figure>`)
          .join("")}</div>
        ${tray.length ? `<button type="button" class="tidy-btn" data-a="readTray">Read ${tray.length} pasted photo${tray.length === 1 ? "" : "s"}</button>` : ""}
      </div>
      <details class="ph-typed"${pastedText ? " open" : ""}>
        <summary><b>Paste typed results instead</b> <span class="mono small">no photo reading needed</span></summary>
        <p class="mono small">One block per class and subject. A heading line with “|”, then one student per line:
        name, then CA, Exam and the total from the paper, e.g. “pacific pleasance: 30 60 90”. A line on its own like “JSS 1 Mathematics” or just “English” starts a new subject. “abs” for absent, “?” after a number you weren’t sure of.</p>
        <pre class="ph-example">JSS 1 Mathematics
pacific pleasance: 30 60 90
adebayo samuel: 25 40 65

English Studies
pacific pleasance: 28 50 78</pre>
        <textarea id="phText" rows="10" placeholder="Paste the results here">${esc(pastedText)}</textarea>
        <button type="button" class="tidy-btn" data-a="readText">Check these results</button>
      </details>
      <ul class="ph-tips mono small">
        <li>Lay the sheet flat, in good light, with no shadow across it.</li>
        <li>Fill the frame with the names and scores.</li>
        <li>Make sure each page shows the subject and class (write them on top if not).</li>
        <li>Three photos are read at a time, each in under a minute: about 15 minutes for 40 pages. You can start checking while the rest are read.</li>
      </ul>
    </div>`;
}

body.addEventListener("change", async (e) => {
  if (e.target.id === "phTerm") opts.term = e.target.value;
  if (e.target.id !== "phFiles") return;
  const files = [...e.target.files];
  e.target.value = "";
  if (!files.length) return;
  opts.session = $("phSession")?.value.trim() || opts.session;
  opts.subject = $("phSubject")?.value.trim() ?? opts.subject;
  readAll(files);
});

// ---------------- Pasting photos ----------------
function clearTray() {
  for (const t of tray) URL.revokeObjectURL(t.url);
  tray = [];
}
const pastedImages = (e) =>
  [...(e.clipboardData?.items ?? [])]
    .filter((it) => it.kind === "file" && it.type.startsWith("image/"))
    .map((it, k) => {
      const f = it.getAsFile();
      return f && new File([f], `pasted-${Date.now()}-${k}.${f.type.split("/")[1] || "png"}`, { type: f.type });
    })
    .filter(Boolean);

// While reading or checking, a pasted photo joins the batch at once. On the first screen it
// waits in the tray, so the term and session can still be set before reading starts. Pasting
// on Score Sheets or Report Cards opens the reader with the photo in the tray.
document.addEventListener("paste", (e) => {
  const files = pastedImages(e);
  if (!files.length) return;
  if (!dialog.open) {
    if ($("scores")?.hidden && $("reports")?.hidden) return;
    if (e.target.closest?.("input, textarea, [contenteditable='true']")) return;
    open();
  }
  e.preventDefault();
  if (body.querySelector(".ph-review")) return readAll(files);
  tray.push(...files.map((file) => ({ file, url: URL.createObjectURL(file) })));
  renderStart();
  body.querySelector(".ph-tray")?.focus();
});
// The tray only takes pasted photos, never typed text.
body.addEventListener("beforeinput", (e) => {
  if (e.target.closest?.(".ph-tray")) e.preventDefault();
});
body.addEventListener("drop", (e) => {
  const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith("image/"));
  if (!files.length) return;
  e.preventDefault();
  if (body.querySelector(".ph-review")) return readAll(files);
  tray.push(...files.map((file) => ({ file, url: URL.createObjectURL(file) })));
  renderStart();
});
body.addEventListener("dragover", (e) => e.preventDefault());
body.addEventListener("input", (e) => {
  if (e.target.id === "phSession") opts.session = e.target.value.trim();
  if (e.target.id === "phSubject") opts.subject = e.target.value.trim();
  if (e.target.id === "phText") pastedText = e.target.value;
});

// ---------------- Step 2: read ----------------
async function shrink(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!bitmap) throw new Error("This photo type can’t be opened here. Try a JPEG or PNG.");
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.86));
  const data = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1]);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
  return { data, url: URL.createObjectURL(blob) };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function callReader(image) {
  const send = () =>
    fetch("/api/read-sheet", {
      method: "POST",
      headers: { "content-type": "application/json", "x-primpac-code": store.get(CODE_KEY) ?? "" },
      body: JSON.stringify({
        image,
        mediaType: "image/jpeg",
        subject: opts.subject,
        known: knownForPhoto(batchSheets(), opts.term, opts.session),
      }),
    });
  let res = await send();
  if (res.status === 401) {
    const code = await askCode();
    if (!code) throw new Error("A code is needed to read photos.");
    res = await send();
    if (res.status === 401) {
      store.set(CODE_KEY, "");
      codeAsk = null;
      throw new Error("That code didn’t work.");
    }
  }
  const out = await res.json().catch(() => null);
  if (res.status === 404 || !out) throw new Error("Photo reading only works on the live site, not this preview.");
  if (!res.ok) throw Object.assign(new Error(out.message || "The photo couldn’t be read."), { status: res.status });
  return out.blocks;
}

// Several photos may hit the code check at once: ask once.
let codeAsk = null;
function askCode() {
  codeAsk ??= Promise.resolve().then(() => {
    const code = prompt("Enter the school’s photo-reading code:");
    if (code) store.set(CODE_KEY, code.trim());
    return code?.trim() || "";
  });
  return codeAsk;
}

// Saved sheets plus the tables already read in this batch.
const batchSheets = () => [...getSheets(), ...draftSheets(drafts, opts.term, opts.session)];

const WORKERS = 3;
let running = 0;

function readAll(files) {
  for (const file of files) photos.push({ file, url: "", status: "waiting", message: "" });
  if (!body.querySelector(".ph-review")) renderReview();
  else refresh();
  pump();
}

function pump() {
  while (running < WORKERS) {
    const i = photos.findIndex((p) => p.status === "waiting");
    if (i < 0) return;
    running++;
    readOne(i).finally(() => {
      running--;
      pump();
    });
  }
}

async function readOne(i) {
  const p = photos[i];
  p.status = "reading";
  p.message = "";
  refresh();
  try {
    if (!p.data) {
      const { data, url } = await shrink(p.file);
      Object.assign(p, { data, url });
      refresh();
    }
    let blocks;
    // Google's free tier allows only so many photos a minute: wait and try again.
    for (let attempt = 0; ; attempt++) {
      try {
        blocks = await callReader(p.data);
        break;
      } catch (err) {
        if (err.status !== 429 || attempt >= 3 || !photos.includes(p)) throw err;
        for (let s = 30 * (attempt + 1); s > 0; s -= 5) {
          p.message = `Google is busy; trying again in ${s}s`;
          refresh();
          await wait(5000);
        }
        p.message = "";
      }
    }
    if (!photos.includes(p)) return; // closed meanwhile
    const got = blocksToDrafts(blocks, batchSheets(), opts).map((d) => ({ ...d, photo: i, open: needsLook(d) }));
    if (!got.length) throw new Error("No names and scores were found on this photo.");
    drafts.push(...got);
    p.status = "done";
  } catch (err) {
    p.status = "error";
    p.message = err.message || "The photo couldn’t be read.";
  }
  refresh();
}

// ---------------- Step 3: check ----------------
const BADGE = {
  same: ["ok", "on the class list"],
  fuzzy: ["near", "matched to the class list"],
  new: ["new", "new student"],
};

function rowState(r) {
  const c = rowCheck(r.scores, r.writtenTotal);
  if (!c.ok) return { cls: "bad", text: `adds to ${c.sum}, paper says ${r.writtenTotal}` };
  if (r.unclear) return { cls: "unclear", text: "hard to read" };
  return { cls: "", text: r.writtenTotal != null ? "✓" : "" };
}

// A table needs a look if a row doesn't add up, is hard to read, or a name or label is missing.
function needsLook(d) {
  return (
    !d.className.trim() ||
    !d.subject.trim() ||
    d.rows.some((r) => r.unclear || r.matched === "new" || r.matched === "fuzzy" || !rowCheck(r.scores, r.writtenTotal).ok)
  );
}

function draftHTML(d, di) {
  const hasTotal = d.rows.some((r) => r.writtenTotal != null);
  const rows = d.rows
    .map((r, ri) => {
      const st = rowState(r);
      const [bcls, btext] = BADGE[r.matched] ?? [];
      const was = r.matched === "fuzzy" && r.written !== r.name ? ` (written “${esc(r.written)}”)` : "";
      return `<tr class="${st.cls}" data-r="${ri}">
        <td class="num">${ri + 1}</td>
        <td class="name"><input data-f="name" value="${esc(r.name)}" aria-label="Name" />${
          bcls ? `<span class="ph-badge ${bcls}">${btext}${was}</span>` : ""
        }</td>
        ${r.scores
          .map(
            (v, j) =>
              `<td class="score"><input data-f="s" data-j="${j}" type="number" inputmode="decimal" step="any" value="${v ?? ""}" aria-label="${esc(d.columns[j].name)}" /></td>`,
          )
          .join("")}
        ${hasTotal ? `<td class="paper">${r.writtenTotal ?? ""}</td>` : ""}
        <td class="check" data-out="check">${esc(st.text)}</td>
        <td><button type="button" class="mini" data-a="delrow" aria-label="Remove row">×</button></td>
      </tr>`;
    })
    .join("");
  const bad = d.rows.filter((r) => !rowCheck(r.scores, r.writtenTotal).ok).length;
  const head = `<div class="ph-draft-head">
      <label class="ph-inc"><input type="checkbox" data-f="include" ${d.include ? "checked" : ""} /> Save</label>
      <label class="field compact"><span class="mono small">Class</span><input data-f="className" value="${esc(d.className)}" placeholder="e.g. JSS 1" /></label>
      <label class="field compact"><span class="mono small">Subject</span><input data-f="subject" value="${esc(d.subject)}" placeholder="e.g. Mathematics" /></label>
      <span class="mono small ph-count">${d.rows.length} students${bad ? ` · <b class="ph-warn">${bad} don’t add up</b>` : ""} ·
        ${d.photo < 0 ? "pasted" : `<a href="${photos[d.photo]?.url ?? "#"}" target="_blank" rel="noopener">photo ${d.photo + 1}</a>`}</span>
      <button type="button" class="mini" data-a="toggle">${d.open ? "Hide" : "Show"}</button>
    </div>`;
  if (!d.open)
    return `<section class="ph-draft shut${d.include ? "" : " off"}" data-d="${di}">${head}
      <p class="ph-fine mono small">✓ Every row adds up and every name is on the class list.</p></section>`;
  return `<section class="ph-draft${d.include ? "" : " off"}" data-d="${di}">
    ${head}
    ${d.note ? `<p class="ph-note">${esc(d.note)}</p>` : ""}
    <div class="table-scroll">
      <table class="score-table ph-table">
        <thead><tr>
          <th class="num">#</th><th class="name">Name</th>
          ${d.columns
            .map(
              (c, j) =>
                `<th class="score"><input class="ph-col" data-f="colname" data-j="${j}" value="${esc(c.name)}" aria-label="Column name" /><span class="mono small">/<input class="ph-col max" data-f="colmax" data-j="${j}" type="number" value="${c.max}" aria-label="Out of" /></span></th>`,
            )
            .join("")}
          ${hasTotal ? `<th class="paper">Paper total</th>` : ""}
          <th class="check">Check</th><th></th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </section>`;
}

function photoHTML(p, i) {
  const cap =
    p.status === "waiting"
      ? `Photo ${i + 1}: waiting`
      : p.status === "reading"
        ? `<span class="ph-spin" aria-hidden="true"></span> ${p.message ? esc(p.message) : `Reading photo ${i + 1}…`}`
        : p.status === "error"
          ? `Photo ${i + 1}: ${esc(p.message)} <button type="button" class="mini" data-a="retry" data-p="${i}">Try again</button>`
          : `Photo ${i + 1} · ${drafts.filter((d) => d.photo === i).length} table(s) · tap to enlarge`;
  return `<figure class="ph-photo ${p.status}">
    ${p.url ? `<a href="${p.url}" target="_blank" rel="noopener"><img src="${p.url}" alt="Photo ${i + 1}" loading="lazy" /></a>` : `<div class="ph-ph"></div>`}
    <figcaption class="mono small">${cap}</figcaption>
  </figure>`;
}

function summaryHTML() {
  const done = photos.filter((p) => p.status === "done" || p.status === "error").length;
  const failed = photos.filter((p) => p.status === "error").length;
  const included = drafts.filter((d) => d.include);
  const bad = included.reduce((n, d) => n + d.rows.filter((r) => !rowCheck(r.scores, r.writtenTotal).ok).length, 0);
  const unclear = included.reduce((n, d) => n + d.rows.filter((r) => r.unclear).length, 0);
  const classes = new Set(included.map((d) => d.className.trim().toLowerCase()).filter(Boolean)).size;
  const progress = busy()
    ? `<b>Read ${done} of ${photos.length} photos.</b> You can check tables below while the rest are read. `
    : photos.length > 1
      ? `<b>All ${photos.length} photos read${failed ? `, ${failed} couldn’t be` : ""}.</b> `
      : "";
  if (!photos.length && drafts.length) return `${included.length} table${included.length === 1 ? "" : "s"} across ${classes} class${classes === 1 ? "" : "es"} pasted. ${
    bad ? `<b class="ph-warn">${bad} row${bad === 1 ? "" : "s"} don’t add up to the total given.</b> ` : "Every row with a total adds up. "
  }${unclear ? `${unclear} marked “?”: check those against the paper. ` : ""}Tables that look right are folded; open any to check.`;
  if (!drafts.length) return `${progress}${busy() ? "Reading usually takes under a minute a photo…" : "Nothing to check yet."}`;
  return `${progress}${included.length} table${included.length === 1 ? "" : "s"} across ${classes} class${classes === 1 ? "" : "es"}. ${
    bad
      ? `<b class="ph-warn">${bad} row${bad === 1 ? "" : "s"} don’t add up to the total on the paper.</b> Compare them with the photo and fix the score. `
      : "Every row with a total on the paper adds up. "
  }${unclear ? `${unclear} marked “hard to read”: check those too. ` : ""}Tables that look right are folded; open any to check.`;
}

function renderReview() {
  body.innerHTML = `
    <div class="ph-review">
      <aside class="ph-photos">
        <div class="ph-photo-list"></div>
        <label class="link-btn ph-more"><input type="file" id="phFiles" accept="image/*" multiple hidden />+ Add more photos</label>
      </aside>
      <div class="ph-drafts">
        <p class="ph-summary"></p>
        <div class="ph-draft-list"></div>
      </div>
    </div>
    <div class="ph-actions">
      <span class="mono small"></span>
      <button type="button" class="link-btn" data-a="cancel">Cancel</button>
      <button type="button" class="tidy-btn" data-a="save">Save to score sheets</button>
    </div>`;
  refresh();
}

// Update the review in place as photos come back, without touching tables already on
// screen, so whatever the teacher is typing keeps its place.
function refresh() {
  const list = body.querySelector(".ph-photo-list");
  if (!list) return;
  list.innerHTML = photos.map(photoHTML).join("");
  body.querySelector(".ph-summary").innerHTML = summaryHTML();
  const box = body.querySelector(".ph-draft-list");
  for (let di = box.children.length; di < drafts.length; di++) box.insertAdjacentHTML("beforeend", draftHTML(drafts[di], di));
  updateFooter();
}

function redrawDraft(di) {
  const sec = body.querySelector(`.ph-draft[data-d="${di}"]`);
  if (sec) sec.outerHTML = draftHTML(drafts[di], di);
  body.querySelector(".ph-summary").innerHTML = summaryHTML();
  updateFooter();
}

// Edits in the review keep focus: only the row's check and the footer are updated.
body.addEventListener("input", (e) => {
  const t = e.target;
  const sec = t.closest(".ph-draft");
  if (!sec) return;
  const d = drafts[Number(sec.dataset.d)];
  const f = t.dataset.f;
  if (f === "className" || f === "subject") d[f] = t.value;
  else if (f === "colname") d.columns[Number(t.dataset.j)].name = t.value;
  else if (f === "colmax") d.columns[Number(t.dataset.j)].max = Math.max(1, Number(t.value) || 1);
  else {
    const tr = t.closest("tr[data-r]");
    const r = d.rows[Number(tr.dataset.r)];
    if (f === "name") r.name = t.value;
    if (f === "s") r.scores[Number(t.dataset.j)] = t.value === "" ? null : Number(t.value);
    if (f === "s") r.unclear = false; // the teacher has looked at it
    const st = rowState(r);
    tr.className = st.cls;
    tr.querySelector('[data-out="check"]').textContent = st.text;
  }
  updateFooter();
});
body.addEventListener("change", (e) => {
  if (e.target.dataset.f !== "include") return;
  const di = Number(e.target.closest(".ph-draft").dataset.d);
  drafts[di].include = e.target.checked;
  redrawDraft(di);
});

function updateFooter() {
  const included = drafts.filter((d) => d.include);
  const missing = included.filter((d) => !d.className.trim() || !d.subject.trim()).length;
  const btn = body.querySelector('[data-a="save"]');
  if (btn) btn.disabled = !included.length || missing > 0 || busy();
  if (btn) btn.textContent = busy() ? "Still reading photos…" : `Save ${included.length} table${included.length === 1 ? "" : "s"}`;
  const msg = body.querySelector(".ph-actions .mono");
  if (msg) msg.textContent = missing ? `Fill in the class and subject for ${missing} table${missing === 1 ? "" : "s"} (open them to see which).` : "";
}

body.addEventListener("click", (e) => {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  if (b.dataset.a === "cancel") return close();
  if (b.dataset.a === "untray") {
    const [t] = tray.splice(Number(b.dataset.t), 1);
    URL.revokeObjectURL(t.url);
    return renderStart();
  }
  if (b.dataset.a === "readText") {
    opts.session = $("phSession")?.value.trim() || opts.session;
    opts.subject = $("phSubject")?.value.trim() ?? opts.subject;
    const { blocks, problems } = parsePasted(pastedText);
    if (!blocks.length) return alert("No students and scores were found. Check it follows the example: a heading line with “|”, then one student per line.");
    const known = [];
    for (const b of blocks) {
      known.push(...blocksToDrafts([b], [...getSheets(), ...draftSheets(known, opts.term, opts.session)], opts));
    }
    drafts.push(...known.map((d) => ({ ...d, photo: -1, note: d.note, open: needsLook(d) })));
    if (problems.length) drafts[0].note = `${problems.length} line${problems.length === 1 ? "" : "s"} couldn’t be read: ${problems.slice(0, 3).join("; ")}`;
    renderReview();
    return;
  }
  if (b.dataset.a === "readTray") {
    opts.session = $("phSession")?.value.trim() || opts.session;
    opts.subject = $("phSubject")?.value.trim() ?? opts.subject;
    const files = tray.map((t) => t.file);
    clearTray();
    return readAll(files);
  }
  if (b.dataset.a === "delrow") {
    const d = drafts[Number(b.closest(".ph-draft").dataset.d)];
    d.rows.splice(Number(b.closest("tr").dataset.r), 1);
    return redrawDraft(Number(b.closest(".ph-draft").dataset.d));
  }
  if (b.dataset.a === "toggle") {
    const di = Number(b.closest(".ph-draft").dataset.d);
    drafts[di].open = !drafts[di].open;
    return redrawDraft(di);
  }
  if (b.dataset.a === "retry") {
    const p = photos[Number(b.dataset.p)];
    Object.assign(p, { status: "waiting", message: "" });
    refresh();
    return pump();
  }
  if (b.dataset.a === "save") save();
});

function save() {
  const included = drafts.filter((d) => d.include);
  const bad = included.reduce((n, d) => n + d.rows.filter((r) => !rowCheck(r.scores, r.writtenTotal).ok).length, 0);
  if (bad && !confirm(`${bad} row${bad === 1 ? " still doesn’t" : "s still don’t"} add up to the paper’s total. Save anyway?`)) return;

  const sheets = getSheets();
  const created = [];
  const lines = [];
  let openId = null;
  for (const d of included) {
    const all = [...sheets, ...created];
    const r = applyDraft(
      { ...d, className: d.className.trim(), subject: d.subject.trim() },
      all,
      { term: opts.term, session: opts.session, make: (from) => newSheet(from), uid },
    );
    if (r.created) created.push(r.sheet);
    openId ??= r.sheet.id;
    lines.push(
      `${r.sheet.className} · ${r.sheet.subject}: ${r.created ? "new sheet" : "updated"}, ${r.filled} student${r.filled === 1 ? "" : "s"}${
        r.added && !r.created ? ` (${r.added} new)` : ""
      }`,
    );
  }
  saveFromIntake(created, openId);
  drafts = [];
  photos = [];
  dialog.close();
  const classes = new Set(included.map((d) => d.className.trim().toLowerCase())).size;
  if (classes > 1 && confirm(`Saved ${included.length} tables for ${classes} classes.\n\n${lines.join("\n")}\n\nSee every class’s results now?`)) {
    try {
      sessionStorage.setItem("pq.reportGroup", "school");
    } catch {}
    location.hash = "#reports";
  } else if (classes <= 1) alert(`Saved.\n\n${lines.join("\n")}\n\nOpen Report Cards when every subject is in.`);
}

$("photoBtn").addEventListener("click", open);
$("photoClose").addEventListener("click", close);
dialog.addEventListener("cancel", (e) => {
  e.preventDefault();
  close();
});
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-act='photo']")) open();
});
