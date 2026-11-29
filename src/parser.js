// Turns pasted exam text into [{ text, options: [{ letter, text }] }].
// Handles "1." "1)" "Q1." "Question 1:" numbering, A–E options as "A." "A)" "(a)" "a:",
// several options on one line, and unnumbered questions separated by blank lines.
// Blocks with fewer than two options (headings, instructions) come back in `skipped`.

const LETTERS = "abcde";
const Q_MARK = /^(?:q(?:uestion)?\s*)?(\d{1,3})\s*[.):\-]\s*(.*)$/i;
const OPT_MARK = /^\(?([a-e])\s*[.):\-]\s*(.+)$/i;
const OPT_INLINE = /(^|\s)\(?([a-e])\s*[.)]\s+/gi;
const ANSWER = /^(?:ans(?:wer)?|correct(?: answer)?|key)\s*[:.\-=]/i;

// Split "A. 3  B. 4  C. 5" (or "Which is prime? A) 4 B) 9") into separate lines,
// but only when the letters run in order a, b, c… so stray initials stay put.
function splitInline(line) {
  const hits = [];
  for (const m of line.matchAll(OPT_INLINE)) {
    hits.push({ letter: m[2].toLowerCase(), at: m.index + m[1].length });
  }
  const run = [];
  for (const h of hits) {
    if (h.letter === LETTERS[run.length]) run.push(h);
  }
  if (run.length < 2) return [line];
  const parts = [];
  if (run[0].at > 0) parts.push(line.slice(0, run[0].at).trim());
  run.forEach((h, i) => parts.push(line.slice(h.at, run[i + 1]?.at ?? line.length).trim()));
  return parts.filter(Boolean);
}

export function parseQuestions(raw) {
  const lines = raw
    .replace(/\r/g, "")
    .replace(/\t/g, " ")
    .split("\n")
    .flatMap((l) => {
      const t = l.trim();
      return t ? splitInline(t) : [""];
    });

  const blocks = [];
  let cur = null;
  let gap = false;

  const start = (text) => {
    cur = { text: text.trim(), options: [] };
    blocks.push(cur);
    gap = false;
  };

  for (const line of lines) {
    if (!line) {
      gap = true;
      continue;
    }
    if (ANSWER.test(line)) continue;

    const q = line.match(Q_MARK);
    if (q) {
      start(q[2]);
      continue;
    }

    const o = line.match(OPT_MARK);
    if (o && cur) {
      cur.options.push({ letter: o[1].toUpperCase(), text: o[2].trim() });
      gap = false;
      continue;
    }

    // Plain text: continues the question until options start; after options (or a
    // blank line once options exist) it opens the next unnumbered question.
    if (!cur || cur.options.length > 0 || (gap && cur.text)) {
      start(line);
    } else {
      cur.text = cur.text ? `${cur.text} ${line}` : line;
      gap = false;
    }
  }

  const questions = [];
  const skipped = [];
  for (const b of blocks) {
    if (b.text && b.options.length >= 2) questions.push(b);
    else if (b.text || b.options.length) skipped.push(b);
  }
  return { questions, skipped };
}
