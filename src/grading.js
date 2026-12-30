// Pure grading helpers shared by Score Sheets and Report Cards (no DOM).

export const GRADES = [
  // The school's (WAEC-style) scale, as printed on its report sheets.
  { min: 75, grade: "A1", remark: "Excellent" },
  { min: 70, grade: "B2", remark: "Very good" },
  { min: 65, grade: "B3", remark: "Good" },
  { min: 60, grade: "C4", remark: "Credit" },
  { min: 55, grade: "C5", remark: "Credit" },
  { min: 50, grade: "C6", remark: "Credit" },
  { min: 45, grade: "D7", remark: "Pass" },
  { min: 40, grade: "D8", remark: "Pass" },
  { min: 0, grade: "F9", remark: "Needs improvement" },
];
export const PASS_MARK = 40;
export const TERMS = ["First Term", "Second Term", "Third Term"];

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const ordinal = (n) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
export const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export const gradeFor = (pct) => GRADES.find((x) => pct >= x.min);

export function compute(sheet) {
  const maxTotal = sheet.columns.reduce((a, c) => a + (Number(c.max) || 0), 0);
  const rows = sheet.students.map((st) => {
    const vals = sheet.columns.map((c) => st.scores[c.id]);
    const any = vals.some((v) => v != null && v !== "");
    const total = vals.reduce((a, v) => a + (Number(v) || 0), 0);
    const pct = maxTotal ? (total / maxTotal) * 100 : 0;
    const g = any ? GRADES.find((x) => pct >= x.min) : null;
    return { st, any, total, pct, grade: g?.grade ?? "", remark: g?.remark ?? "" };
  });
  // Positions: highest total first, ties share a position (1st, 2nd, 2nd, 4th).
  const scored = rows.filter((r) => r.any).sort((a, b) => b.total - a.total);
  scored.forEach((r, i) => {
    r.position = i > 0 && r.total === scored[i - 1].total ? scored[i - 1].position : i + 1;
  });
  const totals = scored.map((r) => r.total);
  const summary = {
    count: sheet.students.length,
    scored: scored.length,
    maxTotal,
    average: totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : null,
    highest: totals.length ? Math.max(...totals) : null,
    lowest: totals.length ? Math.min(...totals) : null,
    passed: scored.filter((r) => r.pct >= PASS_MARK).length,
  };
  return { rows, summary };
}
