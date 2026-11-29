// Turns pasted exam text into questions: [{ text, options: [{ letter, text }], answer, issues }].
//
// Copying from Word, PDF or WhatsApp mangles the layout, so this is deliberately forgiving:
// - numbering is optional ("1." "1)" "Q1." "Question 1:" or none at all)
// - options may be A–E as "A." "A)" "(a)" "a:", one per line or several on one line
// - lines broken mid-sentence are joined back to the question or option they belong to
// - a question glued onto the end of the previous option D is split back out
// - a whole paper pasted as one long line is split into questions
// - options with their letters stripped (Word auto-lists) are re-lettered
// - "Ans: B" lines are kept as the answer but never displayed
// Blocks that still don't look like a question (headings, instructions) come back in `skipped`.

const LETTERS = "ABCDE";
const Q_MARK = /^(?:q(?:uestion)?\s*)?(\d{1,3})\s*[.):](?!\d)\s*(.*)$/i;
const LEAD_OPT = /^\(?([A-Ea-e])\s*[.):\-]\s*/;
const MID_OPT = /([\s,;])\(?(?:([A-E])\s*[.)]|([a-e])\s*\))\s*/g;
const ANSWER = /^(?:ans(?:wer)?|correct(?:\s+answer)?|key)\s*[:.\-=]\s*\(?([A-Ea-e])?/i;
const STARTERS =
  /^(?:Which|What|Who|Whom|Whose|When|Where|Why|How|The|A|An|In|If|Name|Choose|Select|Identify|State|Give|Find|Calculate|Solve|Simplify|One|All|Any|Each|Most|This|These|That|Those|Complete|Fill)\b/;

const looksLikeQuestion = (s) => /\?\s*$|_{2,}|\.{4,}|:\s*$/.test(s);
const startsLower = (s) => /^[a-z(]/.test(s);

function normalize(raw) {
  return raw
    .replace(/\r/g, "")
    .replace(/[   \t]/g, " ")
    .replace(/[​-‍﻿]/g, "")
    .replace(/[–—]/g, "-")
    .replace(/^[ ]*[•●▪◦\-*][ ]+/gm, "")
    .split("\n")
    .map((l) => l.replace(/ {2,}/g, " ").trim());
}

function markers(line) {
  const hits = [];
  const lead = line.match(LEAD_OPT);
  if (lead) hits.push({ letter: lead[1].toUpperCase(), at: 0, end: lead[0].length });
  for (const m of line.matchAll(MID_OPT)) {
    const at = m.index + m[1].length;
    if (at > 0) hits.push({ letter: (m[2] || m[3]).toUpperCase(), at, end: m.index + m[0].length });
  }
  return hits;
}

// Cut a line before every mid-line "A." that opens an A, B… run, so a question and its
// options on one line, or a whole paper on one line, become separate pieces.
function preSplit(line) {
  if (!line) return [line];
  const hits = markers(line);
  const cuts = hits
    .filter((h, i) => h.letter === "A" && h.at > 0 && hits.slice(i + 1).find((x) => x.letter !== "A")?.letter === "B")
    .map((h) => h.at);
  if (!cuts.length) return [line];
  return [0, ...cuts].map((c, i, a) => line.slice(c, a[i + 1] ?? line.length).trim()).filter(Boolean);
}

// Option markers in a piece, as one in-order run starting at `next` (continuing the current
// options) or at A (a fresh set), so stray capitals like "vitamin C." don't split anything.
function findOptions(line, next) {
  const hits = markers(line);
  const build = (first) => {
    const run = [];
    for (const h of hits) if (h.letter === LETTERS[LETTERS.indexOf(first) + run.length]) run.push(h);
    return run;
  };
  const a = build("A");
  const b = next && next !== "A" ? build(next) : [];
  let run = b.length > a.length ? b : a;
  // A lone mid-line marker only counts when it continues the current options.
  if (run.length === 1 && run[0].at > 0 && run[0].letter !== next) run = [];
  if (!run.length) return { lead: line, run: [], fresh: false };
  return {
    lead: line.slice(0, run[0].at).trim(),
    run: run.map((h, i) => ({ letter: h.letter, text: line.slice(h.end, run[i + 1]?.at ?? line.length).trim() })),
    fresh: run[0].letter === "A",
  };
}

// "the height of a person Which of the following is NOT a type?" → ["the height of a person", "Which…?"]
function splitHiddenQuestion(text) {
  const found = [];
  for (const m of text.matchAll(/\s+(?=[A-Z])/g)) {
    if (m.index === 0) continue;
    const before = text[m.index - 1];
    if (/[.!?:;,]/.test(before)) continue;
    const head = text.slice(0, m.index).trim();
    const tail = text.slice(m.index).trim();
    if (tail.length < 10 || !looksLikeQuestion(tail)) continue;
    const score = (STARTERS.test(tail) ? 2 : 0) + (/[a-z0-9)\]'"%]/.test(before) ? 1 : 0);
    found.push({ score, head, tail });
  }
  if (!found.length) return null;
  const [best, second] = [...found].sort((a, b) => b.score - a.score);
  // Unsure when another split point scores nearly as well.
  const unsure = !!second && best.score - second.score < 2;
  return [best.head, best.tail, unsure];
}

export function parseQuestions(raw) {
  const pieces = normalize(raw).flatMap(preSplit);
  const blocks = [];
  let cur = null;
  let gap = false;

  const start = (text = "", extra = {}) => {
    cur = { lines: text ? [text] : [], options: [], answer: null, numbered: false, guessed: false, ...extra };
    blocks.push(cur);
    gap = false;
    return cur;
  };
  const nextLetter = () => (cur?.options.length ? LETTERS[LETTERS.indexOf(cur.options.at(-1).letter) + 1] : "A");
  const lastOpt = () => cur.options.at(-1);
  const appendToLastOption = (t) => {
    lastOpt().text = `${lastOpt().text} ${t}`.trim();
  };
  const isPlain = (l) => l && !ANSWER.test(l) && !Q_MARK.test(l) && !findOptions(l, nextLetter()).run.length;

  for (let i = 0; i < pieces.length; i++) {
    const line = pieces[i];
    if (!line) {
      gap = true;
      continue;
    }

    const ans = line.match(ANSWER);
    if (ans) {
      if (cur && ans[1]) cur.answer = ans[1].toUpperCase();
      continue;
    }

    const q = line.match(Q_MARK);
    if (q) {
      start("", { numbered: true });
      const rest = (q[2] ?? "").trim();
      if (rest) {
        const f = findOptions(rest, "A");
        if (f.lead) cur.lines.push(f.lead);
        for (const o of f.run) cur.options.push(o);
      }
      continue;
    }

    const found = findOptions(line, nextLetter());
    if (found.run.length) {
      const hasOpts = cur && cur.options.length > 0;
      if (found.lead) {
        if (hasOpts && !found.fresh) appendToLastOption(found.lead);
        else if (!cur || hasOpts || (gap && cur.lines.length && !cur.numbered)) start(found.lead);
        else cur.lines.push(found.lead);
      } else if (found.fresh && hasOpts) {
        // A new A-run straight after options: the question text got glued to the last option.
        const split = splitHiddenQuestion(lastOpt().text);
        if (split) lastOpt().text = split[0];
        start(split ? split[1] : "", { guessed: !!split?.[2] });
      } else if (!cur) {
        start("");
      }
      for (const o of found.run) cur.options.push(o);
      gap = false;
      continue;
    }

    // Plain text, no option markers.
    if (!cur) {
      start(line);
      continue;
    }

    if (cur.options.length) {
      if (gap) {
        start(line);
        continue;
      }
      // Gather the run of plain lines, then look at what follows. If a fresh A-run comes
      // next, these lines hold the next question (maybe after the tail of a wrapped option);
      // otherwise they are the rest of the last option.
      let k = i;
      while (k < pieces.length && isPlain(pieces[k])) k++;
      const text = pieces.slice(i, k).join(" ");
      const nxt = pieces[k];
      const f = nxt && !Q_MARK.test(nxt) && !ANSWER.test(nxt) ? findOptions(nxt, nextLetter()) : null;
      const nextFresh = f && f.fresh && !f.lead;

      if (nextFresh) {
        const split = !lastOpt().text || startsLower(text) ? splitHiddenQuestion(text) : null;
        if (split) {
          appendToLastOption(split[0]);
          start(split[1], { guessed: split[2] });
        } else if (lastOpt().text && (looksLikeQuestion(text) || !startsLower(text))) {
          start(text);
        } else {
          appendToLastOption(text);
        }
      } else if (!startsLower(text) && looksLikeQuestion(text)) {
        start(text);
      } else {
        appendToLastOption(text);
      }
      i = k - 1;
      continue;
    }

    // No options yet: more question text, or (letters stripped) bare option lines.
    const qi = cur.lines.findIndex(looksLikeQuestion);
    if (gap && cur.lines.length && !cur.numbered) start(line);
    else if (!cur.numbered && looksLikeQuestion(line) && qi >= 0 && cur.lines.length - qi - 1 >= 2) start(line);
    else {
      cur.lines.push(line);
      gap = false;
    }
  }

  reletterBareOptions(blocks);

  const questions = [];
  const skipped = [];
  for (const b of blocks) {
    const item = {
      text: b.lines.join(" ").replace(/\s+/g, " ").trim(),
      options: b.options,
      answer: b.answer,
      guessed: b.guessed,
    };
    if (item.options.length >= 2) questions.push(item);
    else if (item.text || item.options.length) skipped.push(item);
  }
  flagIssues(questions);
  return { questions, skipped };
}

// Options pasted without letters: the question runs to its ?/____ line, the next lines are
// options. Blocks with more option lines than usual hand the extras to the next question
// (a question that wrapped onto two lines).
function reletterBareOptions(blocks) {
  const bare = blocks.filter((b) => !b.options.length && b.lines.findIndex(looksLikeQuestion) >= 0);
  const after = (b) => b.lines.length - b.lines.findIndex(looksLikeQuestion) - 1;
  const usual = mode(bare.map(after).filter((n) => n >= 2));
  if (!usual) return;
  for (let i = 0; i < bare.length; i++) {
    const b = bare[i];
    const extra = after(b) - usual;
    const nextB = bare[i + 1];
    if (extra > 0 && nextB && blocks.indexOf(nextB) === blocks.indexOf(b) + 1) {
      nextB.lines.unshift(...b.lines.splice(b.lines.length - extra, extra));
    }
  }
  for (const b of bare) {
    const qi = b.lines.findIndex(looksLikeQuestion);
    const n = b.lines.length - qi - 1;
    if (n < 2 || n > 5) continue;
    b.options = b.lines.slice(qi + 1).map((text, j) => ({ letter: LETTERS[j], text }));
    b.lines = b.lines.slice(0, qi + 1);
  }
}

function mode(nums) {
  const c = new Map();
  for (const n of nums) c.set(n, (c.get(n) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

export function flagIssues(questions) {
  const usual = mode(questions.map((q) => q.options.length));
  for (const q of questions) {
    q.issues = [];
    if (!q.text.trim()) q.issues.push("Question text is missing");
    if (q.options.length !== usual) q.issues.push(`Has ${q.options.length} options, most have ${usual}`);
    if (q.options.some((o, i) => o.letter && o.letter !== LETTERS[i])) q.issues.push("Option letters skip or repeat");
    if (q.options.some((o) => !o.text.trim())) q.issues.push("An option is empty");
    if (q.options.some((o) => o.text.length > 140)) q.issues.push("An option is very long; two may have merged");
    if (q.guessed) q.issues.push("Split from the line above; check where the question starts");
  }
  return questions;
}

// Clean, numbered text: what "Tidy up" writes back into the box.
export function serialize(questions) {
  return questions
    .map((q, i) => {
      const opts = q.options.map((o, j) => `${LETTERS[j]}. ${o.text}`).join("\n");
      const ans = q.answer ? `\nAns: ${q.answer}` : "";
      return `${i + 1}. ${q.text}\n${opts}${ans}`;
    })
    .join("\n\n");
}

export { LETTERS };
