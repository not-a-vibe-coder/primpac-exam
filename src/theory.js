// Theory (essay) questions: numbered questions with optional sub-parts and marks.
// Pure functions only, so they can be tested with bun without a page.
//
// Question model: { text, marks, roman?, parts: [{ level: 1|2, text, marks }], issues }
//   roman: the question numbers its parts (i) (ii) (iii) instead of (a) (b) (c).
//   level 1 parts are lettered (a) (b) (c); level 2 parts are roman (i) (ii) under the last letter.

const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"];
const ROMAN_RE = "(?:viii|vii|vi|iv|ix|v|x|i{1,3})";

export const letterFor = (n) => "abcdefghijklmnopqrstuvwxyz"[n] ?? String(n + 1);
export const romanFor = (n) => ROMAN[n] ?? String(n + 1);

// "1." "1)" "Q1." "Question 1:" "1 -" at the start of a line.
const Q_START = /^\s*(?:q(?:uestion|n)?\.?\s*)?(\d{1,3})\s*(?:[.):]|-\s|\s*$)\s*(.*)$/i;
// "(a)" "a)" "a." and the roman forms "(ii)" "ii)" "ii.".
const PART_START = new RegExp(`^\\s*\\(?\\s*(${ROMAN_RE}|[a-h])\\s*[.)]\\s*(.*)$`, "i");
// Marks written in brackets anywhere, or bare at the end of a line: "[5 marks]" "(4mks)" "10 marks".
const MARKS_BRACKET = /\s*[[(]\s*(\d{1,3})\s*(?:marks?|mks?|pts?|points?)\s*\.?\s*[\])]\s*/i;
const MARKS_TAIL = /\s*[-–—]?\s*\b(\d{1,3})\s*(?:marks|mks)\s*\.?\s*$/i;

const HEADER =
  /^(section\s+[a-z0-9]|part\s+[a-z0-9]\b|theory\b|essay\b|instructions?\b|answer\s+(any|all|question|only|four|three|two|five)|attempt\b|time\s*(allowed)?\s*:|duration\b|subject\s*:|class\s*:|name\s*:)/i;

function takeMarks(text) {
  let marks = null;
  let m = text.match(MARKS_BRACKET);
  if (m) {
    marks = Number(m[1]);
    text = (text.slice(0, m.index) + " " + text.slice(m.index + m[0].length)).trim();
  } else if ((m = text.match(MARKS_TAIL))) {
    marks = Number(m[1]);
    text = text.slice(0, m.index).trim();
  }
  return { text: text.replace(/\s+/g, " ").trim(), marks };
}

const tidy = (s) =>
  s
    .replace(/ /g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/\t/g, " ");

// Split "(a) Define erosion. (b) State three types." that sit on one line.
// Only bracketed labels count inline, so "a." inside a sentence is left alone.
function splitInlineParts(line) {
  return line
    // a new numbered question after a finished sentence: "…erosion. [4 marks] 2. Explain…"
    .split(/(?<=[.?!)\]])\s+(?=\d{1,3}[.)]\s+[A-Z(])/)
    .flatMap((l) => l.split(new RegExp(`\\s+(?=\\((?:${ROMAN_RE}|[a-h])\\)\\s)`, "i")))
    .map((s) => s.trim())
    .filter(Boolean);
}

// Is this label a roman numeral part (i, ii…) rather than a letter (a, b…)?
// "i" and "v" and "x" are read as roman unless the letters so far lead up to them.
function isRoman(label, lastLetter) {
  const l = label.toLowerCase();
  if (!new RegExp(`^${ROMAN_RE}$`).test(l)) return false;
  if (l.length > 1) return true;
  // A lone i/v/x: a letter only if it follows straight on (h → i, u → v, w → x).
  return !(lastLetter && lastLetter.charCodeAt(0) + 1 === l.charCodeAt(0));
}

export function parseTheory(raw) {
  const lines = tidy(raw ?? "")
    .split(/\r?\n/)
    .flatMap((l) => splitInlineParts(l));

  const numbered = lines.some((l) => Q_START.test(l));
  return numbered ? parseNumbered(lines) : parseBlocks(raw ?? "");
}

function parseNumbered(lines) {
  const questions = [];
  const intro = [];
  let q = null;
  let part = null;
  let lastLetter = null;

  const addText = (target, text) => {
    const { text: t, marks } = takeMarks(text);
    if (marks != null) target.marks = marks;
    if (t) target.text = target.text ? `${target.text} ${t}` : t;
  };

  for (const line of lines) {
    if (!line.trim()) continue;
    const qm = line.match(Q_START);
    if (qm) {
      q = { text: "", marks: null, parts: [] };
      questions.push(q);
      part = null;
      lastLetter = null;
      // "1. (a) Define…" — the first part sits on the question line.
      const rest = qm[2];
      const pm = rest.match(PART_START);
      // Only a first label (a or i) counts here, so a sentence is never mistaken for a part.
      if (pm && (/^\s*\(/.test(rest) || /^[ai]$/i.test(pm[1]))) startPart(pm);
      else addText(q, rest);
      continue;
    }
    const pm = q && line.match(PART_START);
    if (pm) {
      startPart(pm);
      continue;
    }
    if (!q) intro.push(line.trim());
    else if (HEADER.test(line.trim())) continue; // "SECTION C", "Answer any two" between questions
    else addText(part ?? q, line);
  }

  function startPart(pm) {
    const roman = isRoman(pm[1], lastLetter);
    if (!roman) lastLetter = pm[1].toLowerCase();
    // Roman parts with no letters before them are this question's top level: (i) (ii) (iii).
    if (roman && !lastLetter && !q.parts.length) q.roman = true;
    part = { level: roman && lastLetter ? 2 : 1, text: "", marks: null };
    q.parts.push(part);
    addText(part, pm[2]);
  }

  return finish(questions, intro);
}

// No numbers anywhere: one question per paragraph (blank line between them).
function parseBlocks(raw) {
  const blocks = tidy(raw)
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  const intro = [];
  const questions = [];
  for (const b of blocks) {
    const lines = b.split(/\n/).flatMap(splitInlineParts);
    if (!questions.length && lines.every((l) => HEADER.test(l.trim()))) {
      intro.push(...lines.map((l) => l.trim()));
      continue;
    }
    const sub = parseNumbered(["1. " + lines[0], ...lines.slice(1)]);
    questions.push(...sub.questions);
  }
  return finish(questions, intro);
}

function finish(questions, intro) {
  flagTheory(questions);
  return { questions, intro: intro.join("\n") };
}

export function flagTheory(questions) {
  for (const q of questions) {
    const issues = [];
    if (!q.text && !q.parts.length) issues.push("This question is empty.");
    if (q.parts.some((p) => !p.text)) issues.push("One of the parts is empty.");
    const partMarks = q.parts.reduce((n, p) => n + (p.marks ?? 0), 0);
    if (q.marks != null && partMarks && partMarks !== q.marks)
      issues.push(`Parts add up to ${partMarks} marks but the question says ${q.marks}.`);
    if (q.text.length > 900) issues.push("Very long. It may be hard to read on the board.");
    q.issues = issues;
  }
  return questions;
}

// Label each part: (a) (b) for level 1, (i) (ii) under each letter for level 2.
export function partLabels(parts, roman = false) {
  let a = -1;
  let r = -1;
  return parts.map((p) => {
    if (p.level === 2 || roman) return `(${romanFor(++r)})`;
    r = -1;
    return `(${letterFor(++a)})`;
  });
}

export const totalMarks = (q) =>
  q.marks ?? (q.parts.some((p) => p.marks != null) ? q.parts.reduce((n, p) => n + (p.marks ?? 0), 0) : null);

const mk = (m) => (m == null ? "" : ` [${m} mark${m === 1 ? "" : "s"}]`);

export function serializeTheory(questions, intro = "") {
  const out = [];
  if (intro.trim()) out.push(intro.trim(), "");
  questions.forEach((q, i) => {
    out.push(`${i + 1}. ${q.text}${mk(q.marks)}`.trimEnd());
    const labels = partLabels(q.parts, q.roman);
    q.parts.forEach((p, j) => out.push(`${p.level === 2 ? "   " : ""}${labels[j]} ${p.text}${mk(p.marks)}`));
    out.push("");
  });
  return out.join("\n").trim();
}
