// "Read a paper sheet": photograph a handwritten score sheet, have it read on the server
// (api/read-sheet.js), check every row against the paper on screen, then save to sheets.

import { getSheets, getActive, saveFromIntake, newSheet, uid, currentSession, TERMS, esc } from "./scores.js";
import { blocksToDrafts, applyDraft, rowCheck, knownForPhoto } from "./intake.js";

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
let photos = []; // { url, status: "reading" | "done" | "error", message }
let drafts = []; // { ...draft, photo: index }

function open() {
  const ref = getActive() ?? [...getSheets()].sort((a, b) => b.updated - a.updated)[0];
  opts = { term: ref?.term ?? TERMS[0], session: ref?.session ?? currentSession(), subject: "" };
  for (const p of photos) URL.revokeObjectURL(p.url);
  photos = [];
  drafts = [];
  renderStart();
  dialog.showModal();
}

function close() {
  if (drafts.some((d) => d.include) && !confirm("Close without saving these scores?")) return;
  drafts = [];
  dialog.close();
}

// ---------------- Step 1: pick photos ----------------
function renderStart() {
  body.innerHTML = `
    <div class="ph-start">
      <p class="ph-lede">Photograph one teacher’s sheet. Each class table on it is read, and every row
      is checked against the total written on the paper. You check them before anything is saved.</p>
      <div class="ph-opts">
        <label class="field compact"><span class="mono small">Term</span>
          <select id="phTerm">${TERMS.map((t) => `<option${t === opts.term ? " selected" : ""}>${t}</option>`).join("")}</select>
        </label>
        <label class="field compact"><span class="mono small">Session</span>
          <input id="phSession" value="${esc(opts.session)}" />
        </label>
        <label class="field compact"><span class="mono small">Subject (if not on the paper)</span>
          <input id="phSubject" value="${esc(opts.subject)}" placeholder="e.g. Mathematics" />
        </label>
      </div>
      <label class="ph-pick">
        <input type="file" id="phFiles" accept="image/*" multiple hidden />
        <span class="ph-pick-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>
        </span>
        <b>Take or choose photos</b>
        <span class="mono small">One page per photo. Several pages at once is fine.</span>
      </label>
      <ul class="ph-tips mono small">
        <li>Lay the sheet flat, in good light, with no shadow across it.</li>
        <li>Fill the frame with the names and scores.</li>
        <li>Each photo takes about half a minute to read.</li>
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
  await readAll(files);
});
body.addEventListener("input", (e) => {
  if (e.target.id === "phSession") opts.session = e.target.value.trim();
  if (e.target.id === "phSubject") opts.subject = e.target.value.trim();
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

async function callReader(image) {
  const send = () =>
    fetch("/api/read-sheet", {
      method: "POST",
      headers: { "content-type": "application/json", "x-primpac-code": store.get(CODE_KEY) ?? "" },
      body: JSON.stringify({
        image,
        mediaType: "image/jpeg",
        subject: opts.subject,
        known: knownForPhoto(getSheets(), opts.term, opts.session),
      }),
    });
  let res = await send();
  if (res.status === 401) {
    const code = prompt("Enter the school’s photo-reading code:");
    if (!code) throw new Error("A code is needed to read photos.");
    store.set(CODE_KEY, code.trim());
    res = await send();
    if (res.status === 401) {
      store.set(CODE_KEY, "");
      throw new Error("That code didn’t work.");
    }
  }
  const out = await res.json().catch(() => null);
  if (res.status === 404 || !out) throw new Error("Photo reading only works on the live site, not this preview.");
  if (!res.ok) throw new Error(out.message || "The photo couldn’t be read.");
  return out.blocks;
}

async function readAll(files) {
  const start = photos.length;
  for (const f of files) photos.push({ url: "", status: "reading", message: "", name: f.name });
  renderReview();
  for (const [k, file] of files.entries()) {
    const p = photos[start + k];
    try {
      const { data, url } = await shrink(file);
      p.url = url;
      renderReview();
      const blocks = await callReader(data);
      const got = blocksToDrafts(blocks, getSheets(), opts).map((d) => ({ ...d, photo: start + k }));
      if (!got.length) throw new Error("No names and scores were found on this photo.");
      drafts.push(...got);
      p.status = "done";
    } catch (err) {
      p.status = "error";
      p.message = err.message || "The photo couldn’t be read.";
    }
    renderReview();
  }
}

// ---------------- Step 3: check ----------------
const BADGE = {
  same: ["ok", "on the class list"],
  fuzzy: ["near", "matched to the class list"],
  new: ["new", "new pupil"],
};

function rowState(r) {
  const c = rowCheck(r.scores, r.writtenTotal);
  if (!c.ok) return { cls: "bad", text: `adds to ${c.sum}, paper says ${r.writtenTotal}` };
  if (r.unclear) return { cls: "unclear", text: "hard to read" };
  return { cls: "", text: r.writtenTotal != null ? "✓" : "" };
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
  return `<section class="ph-draft${d.include ? "" : " off"}" data-d="${di}">
    <div class="ph-draft-head">
      <label class="ph-inc"><input type="checkbox" data-f="include" ${d.include ? "checked" : ""} /> Save</label>
      <label class="field compact"><span class="mono small">Class</span><input data-f="className" value="${esc(d.className)}" placeholder="e.g. JSS 1" /></label>
      <label class="field compact"><span class="mono small">Subject</span><input data-f="subject" value="${esc(d.subject)}" placeholder="e.g. Mathematics" /></label>
      <span class="mono small ph-count">${d.rows.length} pupils${bad ? ` · <b class="ph-warn">${bad} don’t add up</b>` : ""}</span>
    </div>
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

function renderReview() {
  const reading = photos.some((p) => p.status === "reading");
  const included = drafts.filter((d) => d.include);
  const bad = included.reduce((n, d) => n + d.rows.filter((r) => !rowCheck(r.scores, r.writtenTotal).ok).length, 0);
  const unclear = included.reduce((n, d) => n + d.rows.filter((r) => r.unclear).length, 0);
  const missing = included.filter((d) => !d.className.trim() || !d.subject.trim()).length;

  body.innerHTML = `
    <div class="ph-review">
      <aside class="ph-photos">
        ${photos
          .map(
            (p, i) => `<figure class="ph-photo ${p.status}">
              ${p.url ? `<a href="${p.url}" target="_blank" rel="noopener"><img src="${p.url}" alt="Photo ${i + 1}" /></a>` : `<div class="ph-ph"></div>`}
              <figcaption class="mono small">${
                p.status === "reading"
                  ? `<span class="ph-spin" aria-hidden="true"></span> Reading photo ${i + 1}…`
                  : p.status === "error"
                    ? `Photo ${i + 1}: ${esc(p.message)}`
                    : `Photo ${i + 1} · tap to enlarge`
              }</figcaption>
            </figure>`,
          )
          .join("")}
        <label class="link-btn ph-more"><input type="file" id="phFiles" accept="image/*" multiple hidden />+ Add another photo</label>
      </aside>
      <div class="ph-drafts">
        ${
          drafts.length
            ? `<p class="ph-summary">${
                bad
                  ? `<b class="ph-warn">${bad} row${bad === 1 ? "" : "s"} don’t add up to the total on the paper.</b> Compare them with the photo and fix the score. `
                  : "Every row with a total on the paper adds up. "
              }${unclear ? `${unclear} marked “hard to read”: check those too. ` : ""}Check the names, then save.</p>`
            : reading
              ? `<p class="ph-summary">Reading the photo. This usually takes 20 to 40 seconds…</p>`
              : `<p class="ph-summary">Nothing to check yet.</p>`
        }
        ${drafts.map(draftHTML).join("")}
      </div>
    </div>
    <div class="ph-actions">
      <span class="mono small">${missing ? `Fill in the class and subject for ${missing} table${missing === 1 ? "" : "s"}.` : ""}</span>
      <button type="button" class="link-btn" data-a="cancel">Cancel</button>
      <button type="button" class="tidy-btn" data-a="save" ${!included.length || missing || reading ? "disabled" : ""}>Save to score sheets</button>
    </div>`;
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
  drafts[Number(e.target.closest(".ph-draft").dataset.d)].include = e.target.checked;
  renderReview();
});

function updateFooter() {
  const included = drafts.filter((d) => d.include);
  const missing = included.filter((d) => !d.className.trim() || !d.subject.trim()).length;
  const btn = body.querySelector('[data-a="save"]');
  if (btn) btn.disabled = !included.length || missing > 0 || photos.some((p) => p.status === "reading");
  const msg = body.querySelector(".ph-actions .mono");
  if (msg) msg.textContent = missing ? `Fill in the class and subject for ${missing} table${missing === 1 ? "" : "s"}.` : "";
}

body.addEventListener("click", (e) => {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  if (b.dataset.a === "cancel") return close();
  if (b.dataset.a === "delrow") {
    const d = drafts[Number(b.closest(".ph-draft").dataset.d)];
    d.rows.splice(Number(b.closest("tr").dataset.r), 1);
    return renderReview();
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
      `${r.sheet.className} · ${r.sheet.subject}: ${r.created ? "new sheet" : "updated"}, ${r.filled} pupil${r.filled === 1 ? "" : "s"}${
        r.added && !r.created ? ` (${r.added} new)` : ""
      }`,
    );
  }
  saveFromIntake(created, openId);
  drafts = [];
  dialog.close();
  alert(`Saved.\n\n${lines.join("\n")}\n\nOpen Report Cards when every subject is in.`);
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
