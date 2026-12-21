// Getting paper results into sheets: matching handwritten names to students already in the
// system, checking rows against the total written on paper, turning what was read into
// sheets, and the rapid-typing box. Pure functions only (tested with bun, no page needed).

import { nameKey, classKey } from "./compile.js";

const norm = (s) => String(s ?? "").trim().toLowerCase();

// Edit distance between two short strings.
function distance(a, b) {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

// Two words are the same word give or take a slip of the pen: "Favor"/"Favour",
// "Chimamonda"/"Chimamanda". Short words must match exactly, so "Samuel" is never "Daniel".
const sameWord = (w, x) => w === x || (Math.min(w.length, x.length) >= 4 && distance(w, x) <= Math.max(1, Math.floor(Math.max(w.length, x.length) / 5)));

// How alike two names are, 0..1, ignoring word order, case and punctuation. Names only
// count as alike when every word of the shorter one matches a word of the longer one,
// so "Badmus" matches "Badmus Tolu" but "Adebayo Samuel" never matches "Adebayo Daniel".
export function nameSimilarity(a, b) {
  const ka = nameKey(a);
  const kb = nameKey(b);
  if (!ka || !kb) return 0;
  if (ka === kb) return 1;
  const wa = ka.split(" ");
  const wb = kb.split(" ");
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  const left = [...long];
  for (const w of short) {
    const i = left.findIndex((x) => sameWord(w, x));
    if (i < 0) return 0;
    left.splice(i, 1);
  }
  // Same words with small slips score highest; a missing word (just a surname) a little less.
  return left.length ? 0.85 : 0.95;
}

// The known student a written name is, or null when none fits or two fit equally well
// (e.g. "Badmus" when the class has both "Badmus Tolu" and "Badmus Ade").
export function matchName(name, roster) {
  let best = null;
  let score = 0;
  let tie = false;
  for (const r of roster) {
    const s = nameSimilarity(name, r);
    if (s > score) [best, score, tie] = [r, s, false];
    else if (s && s === score && nameKey(r) !== nameKey(best)) tie = true;
  }
  if (!score || (tie && score < 1)) return null;
  return { name: best, exact: score === 1, score };
}

const sum = (xs) => xs.reduce((a, v) => a + (Number(v) || 0), 0);

// Does a row's scores add up to the total written on paper?
export function rowCheck(scores, writtenTotal) {
  if (writtenTotal == null || scores.every((v) => v == null)) return { ok: true, sum: sum(scores) };
  const s = sum(scores);
  return { ok: Math.abs(s - writtenTotal) < 0.01, sum: s };
}

// Usual "out of" marks when the paper doesn't say.
export function defaultMax(names) {
  const n = names.length;
  return names.map((name, i) => {
    const l = norm(name);
    if (/exam/.test(l)) return 60;
    if (/^c\.?\s?a\b|continuous/.test(l)) return n === 2 ? 40 : 20;
    if (/test/.test(l)) return 20;
    if (n === 2) return i === 0 ? 40 : 60;
    if (n === 3) return i === 2 ? 60 : 20;
    return Math.round(100 / n);
  });
}

// Sheets for the same class, term and session (any subject), newest first.
function classSheets(sheets, className, term, session) {
  const ck = classKey(className);
  return sheets
    .filter((s) => classKey(s.className || "") === ck && s.term === term && (s.session || "").trim() === session.trim())
    .sort((a, b) => b.updated - a.updated);
}

// Every student name known for a class this term (from all its subject sheets).
export function classRoster(sheets, className, term, session) {
  const seen = new Map();
  for (const s of classSheets(sheets, className, term, session))
    for (const st of s.students) if (st.name.trim() && !seen.has(nameKey(st.name))) seen.set(nameKey(st.name), st.name);
  return [...seen.values()];
}

// The class names and students to send along with a photo, so the reader can use known spellings.
export function knownForPhoto(sheets, term, session) {
  const byClass = new Map();
  for (const s of sheets) {
    if (!s.className?.trim() || s.term !== term || (s.session || "").trim() !== session.trim()) continue;
    const k = classKey(s.className);
    if (!byClass.has(k)) byClass.set(k, { className: s.className.trim(), names: new Set() });
    for (const st of s.students) if (st.name.trim()) byClass.get(k).names.add(st.name.trim());
  }
  return [...byClass.values()].map((c) => ({ className: c.className, names: [...c.names] }));
}

// Reader output → drafts the teacher checks on screen.
export function blocksToDrafts(blocks, sheets, { term, session, subject = "" }) {
  return blocks
    .filter((b) => b && Array.isArray(b.rows) && b.rows.length)
    .map((b) => {
      const known = sheets.find((s) => classKey(s.className || "") === classKey(b.className || ""));
      const className = known?.className.trim() || (b.className || "").trim();
      const names = (b.columns?.length ? b.columns : [{ name: "Score", max: null }]).map((c) => c.name?.trim() || "Score");
      const fallback = defaultMax(names);
      const columns = names.map((name, i) => ({ name, max: b.columns?.[i]?.max ?? fallback[i] }));
      const roster = classRoster(sheets, className, term, session);
      return {
        include: true,
        className,
        subject: (b.subject || subject || "").trim(), // the paper first; the typed subject fills gaps
        columns,
        note: b.note || "",
        rows: b.rows.map((r) => {
          const scores = columns.map((_, i) => (typeof r.scores?.[i] === "number" ? r.scores[i] : null));
          const m = matchName(r.name || "", roster);
          return {
            written: (r.name || "").trim(),
            name: m ? m.name : (r.name || "").trim(),
            matched: m ? (m.exact ? "same" : "fuzzy") : roster.length ? "new" : "",
            scores,
            writtenTotal: typeof r.writtenTotal === "number" ? r.writtenTotal : null,
            unclear: !!r.unclear,
          };
        }),
      };
    });
}

// Save a checked draft: fill the matching sheet if there is one (same class, subject, term,
// session), otherwise make a new one that starts with the class's full list of students.
// `make(from)` builds an empty sheet; `uid()` makes ids. Returns { sheet, created, added, filled }.
export function applyDraft(draft, sheets, { term, session, school, make, uid }) {
  const sameClass = classSheets(sheets, draft.className, term, session);
  let sheet = sameClass.find((s) => norm(s.subject) === norm(draft.subject));
  let created = false;
  if (!sheet) {
    const base = sameClass[0];
    sheet = make(base);
    Object.assign(sheet, { className: draft.className, subject: draft.subject, term, session });
    if (school) sheet.school = school;
    sheet.columns = draft.columns.map((c) => ({ id: uid(), name: c.name, max: Number(c.max) || 1 }));
    sheet.students = classRoster(sheets, draft.className, term, session).map((name) => ({ id: uid(), name, scores: {} }));
    created = true;
  } else {
    // Line the draft's columns up with the sheet's: by name first, then by position; add any extra.
    for (const [i, c] of draft.columns.entries()) {
      if (!sheet.columns.some((x) => norm(x.name) === norm(c.name)) && sheet.columns.length <= i)
        sheet.columns.push({ id: uid(), name: c.name, max: Number(c.max) || 1 });
    }
  }
  const colFor = draft.columns.map(
    (c, i) => sheet.columns.find((x) => norm(x.name) === norm(c.name)) ?? sheet.columns[i],
  );

  let added = 0;
  let filled = 0;
  for (const r of draft.rows) {
    if (!r.name.trim()) continue;
    let st = sheet.students.find((x) => nameKey(x.name) === nameKey(r.name));
    if (!st) {
      st = { id: uid(), name: r.name.trim(), scores: {} };
      sheet.students.push(st);
      added++;
    }
    r.scores.forEach((v, i) => {
      if (colFor[i] && v != null) st.scores[colFor[i].id] = v;
    });
    filled++;
  }
  sheet.updated = Date.now();
  return { sheet, created, added, filled };
}

// ---------------- Rapid typing ----------------
// One student per line, scores in column order: "25 28", "25, 28, 53", "abs 40".
// A line with one number more than there are columns has its last number read as the
// written total, and is checked against the sum.
export function parseRapid(text, columnCount) {
  return String(text ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const tokens = line
        .replace(/^\s*\d+\s*[.)]\s+/, "") // a row number like "3." at the start
        .split(/[\s,;/|]+/)
        .filter(Boolean);
      const vals = tokens.map((t) => (/^(-|x|abs|ab|nil|—|–)$/i.test(t) ? null : Number(t)));
      const bad = tokens.filter((t, i) => vals[i] !== null && !Number.isFinite(vals[i]));
      const nums = vals.map((v) => (Number.isFinite(v) ? v : null));
      let scores = nums.slice(0, columnCount);
      let total = null;
      if (nums.length === columnCount + 1) total = nums[columnCount];
      while (scores.length < columnCount) scores.push(null);
      const problems = [];
      if (bad.length) problems.push(`can’t read “${bad.join(" ")}”`);
      if (nums.length > columnCount + 1) problems.push(`${nums.length} numbers for ${columnCount} columns`);
      if (nums.length < columnCount) problems.push(`only ${nums.length} of ${columnCount} scores`);
      const check = rowCheck(scores, total);
      if (!check.ok) problems.push(`adds to ${check.sum}, paper says ${total}`);
      return { line, scores, total, given: Math.min(nums.length, columnCount), problems };
    });
}

// Tables already read in this batch, shaped like sheets, so the next photo's names are
// matched against them too (Maths and English for JSS 1 read in one go agree on spellings).
export function draftSheets(drafts, term, session) {
  return drafts
    .filter((d) => d.include && d.className.trim())
    .map((d) => ({
      className: d.className,
      subject: d.subject,
      term,
      session,
      updated: 0,
      students: d.rows.filter((r) => r.name.trim()).map((r) => ({ name: r.name })),
    }));
}

// Students in one class who are probably the same child spelt two ways: the names are alike
// and they never have a score in the same subject. Each pair is [keep, other], keeping the
// spelling with more subjects.
export function likelySame(pupils) {
  const pairs = [];
  const used = new Set();
  for (const [i, a] of pupils.entries())
    for (const b of pupils.slice(i + 1)) {
      if (used.has(a.key) || used.has(b.key) || !nameSimilarity(a.name, b.name)) continue;
      const overlap = a.results.some((r, j) => r.scored && b.results[j]?.scored);
      if (overlap) continue;
      const pair = a.taken >= b.taken ? [a, b] : [b, a];
      pairs.push(pair);
      used.add(a.key).add(b.key);
    }
  return pairs;
}

// "pacific pleasance:" -> "Pacific Pleasance"; names already in mixed case are left alone.
function tidyName(n) {
  const t = n.replace(/[:.\-–—]+$/, "").replace(/\s+/g, " ").trim();
  if (t !== t.toLowerCase() && t !== t.toUpperCase()) return t;
  return t.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
}

// ---------------- Pasted results (typed out elsewhere, e.g. from photos) ----------------
// One block per class and subject:
//   JSS 1 | Mathematics | CA 40 | Exam 60
//   1. Pacific Pleasance 25 50 75
//   2. Adebayo Samuel 30 41? 71
// A header line has "|" (or starts with "#"): class | subject | columns with their "out of".
// Student lines: an optional row number, the name, then the scores. One number more than the
// columns is the total written on paper (checked). "abs" or "-" is a blank, "?" after a
// number marks it hard to read. Returns blocks shaped like the photo reader's.
export function parsePasted(text) {
  const blocks = [];
  const problems = [];
  let cur = null;
  for (const [n, raw] of String(text ?? "").split(/\r?\n/).entries()) {
    const line = raw.replace(/\*/g, "").trim();
    if (!line) continue;
    if (line.includes("|") || line.startsWith("#")) {
      const parts = line.replace(/^#+\s*/, "").split(/\s*\|\s*|\s+[—–-]\s+/).map((x) => x.trim()).filter(Boolean);
      const columns = parts.slice(2).map((c) => {
        const m = c.match(/^(.*?)\s*\(?\/?\s*(\d+)\)?$/);
        return m ? { name: m[1].trim() || "Score", max: Number(m[2]) } : { name: c, max: null };
      });
      cur = { className: parts[0] ?? "", subject: parts[1] ?? "", columns, rows: [], note: "" };
      blocks.push(cur);
      continue;
    }
    const tokens = line.replace(/^\d+\s*[.)]\s*/, "").split(/[\s,;:]+/).filter(Boolean);
    const isScore = (t) => /^(\d+(\.\d+)?\??|abs|ab|-|–|—|x|nil)$/i.test(t);
    let k = tokens.length;
    while (k > 0 && isScore(tokens[k - 1])) k--;
    const name = tidyName(tokens.slice(0, k).join(" "));
    const vals = tokens.slice(k);
    // A line with no scores is a heading: "JSS 1 Mathematics", "JSS 2", or just "English".
    if (!vals.some((t) => /^\d/.test(t)) && !/\d\s*$/.test(line.replace(/^.*?(jss|sss|ss|js|primary|basic|year|grade|nursery|kg)\s*\d+/i, ""))) {
      const m = line.match(/^((?:jss|sss|ss|js|primary|basic|year|grade|nursery|kg)\s*\d+\s*[a-z]?)\b\s*[-–—:,.]?\s*(.*)$/i);
      const className = m ? m[1].trim().toUpperCase().replace(/^([A-Z]+)\s*(\d)/, "$1 $2") : (cur?.className ?? "");
      cur = { className, subject: tidyName(m ? m[2] : line), columns: [], rows: [], note: "" };
      blocks.push(cur);
      continue;
    }
    if (!name || !vals.length) {
      problems.push(`Line ${n + 1} skipped: “${line.slice(0, 50)}”`);
      continue;
    }
    if (!cur) {
      cur = { className: "", subject: "", columns: [], rows: [], note: "" };
      blocks.push(cur);
    }
    const nums = vals.map((t) => (/^\d/.test(t) ? Number(t.replace("?", "")) : null));
    cur.rows.push({ name, nums, unclear: vals.some((t) => t.endsWith("?")) });
  }
  // Work out the columns from the rows where the header didn't give them.
  for (const b of blocks) {
    if (!b.columns.length) {
      const counts = b.rows.map((r) => r.nums.length).sort((a, c) => a - c);
      const n = counts[Math.floor(counts.length / 2)] ?? 2;
      const hasTotal = n >= 3 && b.rows.filter((r) => r.nums.length === n).every((r) => Math.abs(r.nums.slice(0, -1).reduce((a, v) => a + (v ?? 0), 0) - (r.nums.at(-1) ?? NaN)) < 0.01);
      const c = hasTotal ? n - 1 : n;
      const names = c === 1 ? ["Score"] : c === 2 ? ["CA", "Exam"] : c === 3 ? ["1st Test", "2nd Test", "Exam"] : Array.from({ length: c }, (_, i) => (i === c - 1 ? "Exam" : `Test ${i + 1}`));
      b.columns = names.map((name) => ({ name, max: null }));
    }
    const c = b.columns.length;
    b.rows = b.rows.map((r) => ({
      name: r.name,
      scores: Array.from({ length: c }, (_, i) => r.nums[i] ?? null),
      writtenTotal: r.nums.length === c + 1 ? r.nums[c] : null,
      unclear: r.unclear || r.nums.length > c + 1 || r.nums.length < c,
    }));
  }
  return { blocks: blocks.filter((b) => b.rows.length), problems };
}
