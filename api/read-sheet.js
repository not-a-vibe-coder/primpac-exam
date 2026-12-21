// Vercel function: reads a photo of a handwritten score sheet with Google's Gemini API
// (free tier) and returns the classes, columns, students and scores it finds, for the
// teacher to check before saving.
//
// Needs GEMINI_API_KEY (free from aistudio.google.com) in the Vercel project's
// environment variables. Optional:
//   GEMINI_MODEL  - another model ID if the default stops being free.
//   PRIMPAC_CODE  - when set, callers must send the same code, so strangers who find
//                   the site can't use up the school's daily allowance.

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
const API_REVISION = "2026-05-20";
const DEFAULT_MODEL = "gemini-3.8-flash";
const MAX_IMAGE_CHARS = 7_000_000; // base64 length; the page shrinks photos well below this
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const nullable = (type) => ({ anyOf: [{ type }, { type: "null" }] });

const SCHEMA = {
  type: "object",
  required: ["blocks"],
  properties: {
    blocks: {
      type: "array",
      description: "One entry per class table on the page, top to bottom.",
      items: {
        type: "object",
        required: ["className", "subject", "columns", "rows", "note"],
        properties: {
          className: { type: "string", description: "e.g. JSS 1. Empty string if not written." },
          subject: { type: "string", description: "e.g. Mathematics. Empty string if not written anywhere on the page." },
          columns: {
            type: "array",
            description: "Score columns only, left to right. Never the Total column.",
            items: {
              type: "object",
              required: ["name", "max"],
              properties: {
                name: { type: "string" },
                max: { ...nullable("integer"), description: "The 'out of' mark if written, e.g. CA (40) -> 40." },
              },
            },
          },
          rows: {
            type: "array",
            items: {
              type: "object",
              required: ["name", "scores", "writtenTotal", "unclear"],
              properties: {
                name: { type: "string" },
                scores: {
                  type: "array",
                  description: "One entry per column, same order. null where the cell is blank.",
                  items: nullable("number"),
                },
                writtenTotal: { ...nullable("number"), description: "The total written on the paper, if there is a Total column." },
                unclear: { type: "boolean", description: "True if any number or the name in this row was hard to read." },
              },
            },
          },
          note: { type: "string", description: "Anything the teacher should check, in one short sentence. Empty if none." },
        },
      },
    },
  },
};

const SYSTEM = `You transcribe photos of handwritten school score sheets from a Nigerian school, exactly as written.

The page may hold several class tables (e.g. "JSS 1", then "JSS 2"); return each as its own block, top to bottom.
Each row is one student: a numbered name, then their scores in columns.

Columns:
- Return only the score columns (e.g. CA, 1st Test, 2nd Test, Exam). If the last column equals the sum of the others on most rows, it is the Total: put it in writtenTotal, not in columns or scores.
- Use the headings as written. If a table has no headings, call two score columns "CA" and "Exam"; three: "1st Test", "2nd Test", "Exam".
- max is the mark a column is out of, only when written (e.g. "CA (40)"); otherwise null.

Subject: a subject written once at the top (e.g. "MATHS") applies to every table on the page unless another is written. Write it in full ("MATHS" -> "Mathematics").

Names: write them as the teacher spelled them, in Title Case, without the row number. If a list of known students is given for the class and a name is clearly the same student, use the known spelling instead. Class names: if a known class matches (e.g. "Jss 1" and "JSS 1"), use the known class name.

Scores: copy the digits you see; never correct or invent them. Keep the row's scores in line with its name even if the handwriting drifts. If a cell is blank, use null. Set unclear to true when you had to guess a digit or a name.

Reply with JSON only, matching the schema.`;

function knownText(known) {
  if (!Array.isArray(known) || !known.length) return "";
  const lines = known
    .slice(0, 40)
    .map((k) => `${String(k.className).slice(0, 40)}: ${(k.names ?? []).slice(0, 80).map((n) => String(n).slice(0, 60)).join("; ")}`);
  return `Known classes and students already in the system:\n${lines.join("\n")}`;
}

const json = (status, body) => Response.json(body, { status });

// The model's text: every text block of every model_output step.
const outputText = (data) =>
  (data?.steps ?? [])
    .filter((s) => s.type === "model_output")
    .flatMap((s) => s.content ?? [])
    .filter((c) => c.type === "text" && typeof c.text === "string")
    .map((c) => c.text)
    .join("");

// Tolerates a reply wrapped in ```json fences.
function parseReply(text) {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(t);
}

export async function POST(request) {
  const code = process.env.PRIMPAC_CODE;
  if (code && request.headers.get("x-primpac-code") !== code) {
    return json(401, { error: "code", message: "Enter the school's photo-reading code to use this." });
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return json(503, { error: "setup", message: "Photo reading isn't set up yet: add GEMINI_API_KEY in Vercel." });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: "bad", message: "The photo didn't arrive properly. Try again." });
  }
  const { image, mediaType, known, subject } = body ?? {};
  if (typeof image !== "string" || !TYPES.has(mediaType) || image.length > MAX_IMAGE_CHARS) {
    return json(400, { error: "bad", message: "That photo couldn't be used. Try a JPEG or PNG under 5 MB." });
  }

  const hint = [knownText(known), subject ? `If no subject is written on this page, it is: ${String(subject).slice(0, 60)}.` : ""]
    .filter(Boolean)
    .join("\n\n");

  let res;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key, "Api-Revision": API_REVISION },
      body: JSON.stringify({
        model: process.env.GEMINI_MODEL || DEFAULT_MODEL,
        store: false, // nothing kept on Google's side for later retrieval
        system_instruction: SYSTEM,
        input: [
          { type: "image", data: image, mime_type: mediaType },
          { type: "text", text: `${hint ? hint + "\n\n" : ""}Transcribe every class table on this score sheet.` },
        ],
        response_format: { type: "text", mime_type: "application/json", schema: SCHEMA },
        generation_config: { thinking_level: "medium", max_output_tokens: 16000 },
      }),
    });
  } catch (err) {
    console.error(err);
    return json(502, { error: "ai", message: "Couldn't reach the reader. Try again shortly." });
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    console.error(res.status, JSON.stringify(data?.error ?? data).slice(0, 500));
    if (res.status === 429)
      return json(429, { error: "busy", message: "The free daily allowance for photo reading is used up, or too many photos went at once. Wait a minute (or until tomorrow) and try again." });
    if (res.status === 401 || res.status === 403)
      return json(503, { error: "setup", message: "The Gemini key in Vercel isn't working. Check GEMINI_API_KEY." });
    if (res.status === 400 || res.status === 413)
      return json(400, { error: "bad", message: "The photo couldn't be read. Try a clearer or smaller photo." });
    return json(502, { error: "ai", message: "The reader is having trouble right now. Try again shortly." });
  }

  if (data?.status === "incomplete")
    return json(422, { error: "long", message: "That page has too much on it. Photograph half of it at a time." });
  if (data?.status && data.status !== "completed")
    return json(422, { error: "failed", message: "This photo couldn't be read. Try a clearer photo of the score sheet." });

  try {
    const parsed = parseReply(outputText(data));
    return json(200, { blocks: Array.isArray(parsed.blocks) ? parsed.blocks : [] });
  } catch {
    return json(502, { error: "ai", message: "The reader gave an unreadable answer. Try again." });
  }
}
