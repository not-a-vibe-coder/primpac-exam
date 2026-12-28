// Pure class compilation for Report Cards (no DOM): groups sheets by class/term/session,
// matches students across subjects by name and ranks them.

import { compute, gradeFor } from "./grading.js";

export const nameKey = (n) =>
  n
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" "); // "Okafor Adaeze" and "adaeze  okafor." are the same student
export const classKey = (c) => c.toLowerCase().replace(/[^a-z0-9]/g, "");
export const groupKey = (s) => `${classKey(s.className || "")}|${s.term}|${(s.session || "").trim()}`;

export function groups(sheets) {
  const map = new Map();
  for (const s of sheets) {
    if (!s.className?.trim()) continue;
    const k = groupKey(s);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(s);
  }
  return [...map.entries()]
    .map(([key, sheets]) => {
      const newest = [...sheets].sort((a, b) => b.updated - a.updated)[0];
      return { key, sheets, className: newest.className, term: newest.term, session: newest.session, school: newest.school, updated: newest.updated };
    })
    .sort((a, b) => b.updated - a.updated);
}

function mostCommon(list) {
  const c = new Map();
  for (const x of list) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

// Subjects in the order of the school's report sheets (JSS and SSS); others follow, A–Z.
const ORDER = [
  "mathematics|general mathematics|maths",
  "english|english language|english studies",
  "basic science",
  "basic technology",
  "biology",
  "chemistry",
  "physics",
  "phe|p h e|physical and health education",
  "information technology|computer|computer studies|computer science|ict|digital technology|digital technologies",
  "yoruba|igbo|hausa|nigerian language|nigerian languages",
  "home economics",
  "economics",
  "agricultural science|agric|agriculture",
  "business studies",
  "commerce",
  "crs|c r s|christian religious studies",
  "irs|i r s|islamic religious studies",
  "further mathematics|further maths|f maths",
  "accounting|financial accounting",
  "social studies|social and citizenship|social and citizenship studies",
  "civic education|citizenship and heritage|citizenship and heritage studies|citizenship heritage",
  "security education",
  "french|french language",
  "arabic|arabic language",
  "cca|c c a|cultural and creative arts|visual arts",
  "government",
  "history",
  "food and nutrition",
  "geography",
  "literature|literature in english",
  "marketing",
].map((x) => x.split("|"));
export function subjectRank(name) {
  const k = String(name ?? "").toLowerCase().replace(/[^a-z]+/g, " ").replace(/\s+/g, " ").trim();
  const i = ORDER.findIndex((alts) => alts.includes(k));
  return i < 0 ? ORDER.length : i;
}

// Subjects that fill the same place (Computer Science / Digital Technology / ICT; Civic /
// Citizenship and Heritage) share one key, so one isn't reported missing for having the other.
export function subjectKey(name) {
  const i = subjectRank(name);
  return i < ORDER.length ? `#${i}` : String(name ?? "").trim().toLowerCase();
}

export function compile(group) {
  // One sheet per subject; if a subject was sent twice, the newer copy wins.
  const bySubject = new Map();
  const duplicates = [];
  for (const s of [...group.sheets].sort((a, b) => b.updated - a.updated)) {
    const k = (s.subject || "Untitled").trim().toLowerCase();
    if (bySubject.has(k)) duplicates.push(s.subject || "Untitled");
    else bySubject.set(k, s);
  }
  const subjects = [...bySubject.values()]
    .sort((a, b) => subjectRank(a.subject) - subjectRank(b.subject) || (a.subject || "").localeCompare(b.subject || ""))
    .map((sheet) => {
      const { rows, summary } = compute(sheet);
      const byName = new Map();
      for (const r of rows) if (r.st.name.trim()) byName.set(nameKey(r.st.name), r);
      return { name: sheet.subject || "Untitled", sheet, byName, maxTotal: summary.maxTotal, teacher: sheet.teacher };
    });

  // Score columns across all subjects, matched by name ("1st Test", "Exam"…).
  const columns = [];
  for (const sub of subjects)
    for (const c of sub.sheet.columns) {
      const k = c.name.trim().toLowerCase();
      if (!columns.some((x) => x.key === k)) columns.push({ key: k, name: c.name.trim(), max: Number(c.max) || null });
    }

  // Every student who appears in any subject.
  const spellings = new Map();
  for (const sub of subjects)
    for (const [k, r] of sub.byName) {
      if (!spellings.has(k)) spellings.set(k, []);
      spellings.get(k).push(r.st.name.trim().replace(/\s+/g, " "));
    }

  const pupils = [...spellings.entries()].map(([key, names]) => {
    const results = subjects.map((sub) => {
      const r = sub.byName.get(key);
      return {
        subject: sub.name,
        row: r ?? null,
        scored: !!r?.any,
        cells: columns.map((col) => {
          const c = sub.sheet.columns.find((x) => x.name.trim().toLowerCase() === col.key);
          return c ? (r?.st.scores[c.id] ?? null) : undefined;
        }),
        maxTotal: sub.maxTotal,
      };
    });
    const taken = results.filter((x) => x.scored);
    const total = taken.reduce((a, x) => a + x.row.total, 0);
    const max = taken.reduce((a, x) => a + x.maxTotal, 0);
    const average = taken.length ? taken.reduce((a, x) => a + x.row.pct, 0) / taken.length : null;
    return {
      key,
      name: mostCommon(names),
      results,
      taken: taken.length,
      missing: results.filter((x) => !x.scored).map((x) => x.subject),
      total,
      max,
      average,
      grade: average == null ? "" : gradeFor(average).grade,
    };
  });

  pupils.sort((a, b) => a.name.localeCompare(b.name));
  const ranked = pupils.filter((p) => p.average != null).sort((a, b) => b.average - a.average);
  ranked.forEach((p, i) => {
    p.position = i > 0 && Math.abs(p.average - ranked[i - 1].average) < 1e-9 ? ranked[i - 1].position : i + 1;
  });
  const classAverage = ranked.length ? ranked.reduce((a, p) => a + p.average, 0) / ranked.length : null;

  return { subjects, columns, pupils, ranked: ranked.length, classAverage, duplicates };
}

export function autoComment(avg) {
  if (avg == null) return "";
  // Always encouraging: praise what went well, and point to next term with confidence.
  if (avg >= 75) return "A brilliant term! You are hardworking and focused. Keep shining.";
  if (avg >= 65) return "A very good performance. Your hard work is paying off; keep it up.";
  if (avg >= 55) return "Good work this term. Keep putting in the effort and you will go even higher.";
  if (avg >= 45) return "You are making progress. Stay focused and keep practising; better results are ahead.";
  if (avg >= 40) return "You can do much more. Keep trying, ask questions in class, and you will improve.";
  return "Don’t be discouraged. With steady effort and support, you will do better next term. We are proud of every step you take.";
}

// The principal's comment, written from the student's own results and always encouraging:
// it names their strongest subject and, below the top band, one subject to work on.
// Two wordings per band, picked by name, so a class's cards don't all read the same.
export function principalComment(p) {
  if (p.average == null) return "";
  const first = (p.name.trim().split(/\s+/)[1] ?? p.name.trim().split(/\s+/)[0] ?? "").replace(/^./, (c) => c.toUpperCase());
  const scored = p.results.filter((r) => r.scored).map((r) => ({ s: r.subject, pct: r.maxTotal ? (r.row.total / r.maxTotal) * 100 : 0 }));
  const sorted = [...scored].sort((a, b) => b.pct - a.pct);
  const best = sorted[0]?.s ?? "your subjects";
  const weak = sorted.length > 1 ? sorted.at(-1).s : "";
  const pick = [...p.name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 2;
  const a = p.average;
  const lines =
    a >= 75
      ? [
          `An outstanding result, ${first}! Your excellence in ${best} is an inspiration. Keep aiming high.`,
          `Excellent work, ${first}. You have set a fine example, especially in ${best}. Keep it up!`,
        ]
      : a >= 65
        ? [
            `A very good term, ${first}. Your work in ${best} shows what you can do. Keep pushing for the top.`,
            `Well done, ${first}. You did very well in ${best}; with the same effort in ${weak || "every subject"}, you can reach the very top.`,
          ]
        : a >= 55
          ? [
              `A good effort, ${first}. You did well in ${best}; with a little more focus on ${weak || "your weaker subjects"}, you will do even better.`,
              `Good work, ${first}. Build on your strength in ${best} and give ${weak || "every subject"} extra attention. Greater results are coming.`,
            ]
          : a >= 45
            ? [
                `${first}, you have shown real ability in ${best}. Keep working steadily, especially in ${weak || "your weaker subjects"}, and you will improve.`,
                `A fair term, ${first}. Your effort in ${best} is encouraging; more study in ${weak || "every subject"} will lift your results. We believe in you.`,
              ]
            : [
                `${first}, every term is a fresh start. You did best in ${best}; with hard work and support in ${weak || "every subject"}, we know you can rise.`,
                `Don’t give up, ${first}. Your effort in ${best} shows you can do it. Work hard, ask for help, and next term will be better. We believe in you.`,
              ];
  return lines[pick];
}
