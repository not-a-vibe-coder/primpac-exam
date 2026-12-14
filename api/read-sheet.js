// Vercel function: reads a photo of a handwritten score sheet with Claude and returns the
// classes, columns, pupils and scores it finds, for the teacher to check before saving.
//
// Needs ANTHROPIC_API_KEY in the Vercel project's environment variables.
// Optional PRIMPAC_CODE: when set, callers must send the same code, so strangers who find
// the site can't run up the bill.

import Anthropic from "@anthropic-ai/sdk";

const MAX_IMAGE_CHARS = 7_000_000; // base64 length; the page shrinks photos well below this
const TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

const nullable = (type) => ({ anyOf: [{ type }, { type: "null" }] });

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["blocks"],
  properties: {
    blocks: {
      type: "array",
      description: "One entry per class table on the page, top to bottom.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["className", "subject", "columns", "rows", "note"],
        properties: {
          className: { type: "string", description: "e.g. JSS 1. Empty string if not written." },
          subject: { type: "string", description: "e.g. Mathematics. Empty string if not written anywhere on the page." },
          columns: {
            type: "array",
            description: "Score columns only, left to right. Never the Total column.",
            items: {
              type: "object",
              additionalProperties: false,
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
              additionalProperties: false,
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
Each row is one pupil: a numbered name, then their scores in columns.

Columns:
- Return only the score columns (e.g. CA, 1st Test, 2nd Test, Exam). If the last column equals the sum of the others on most rows, it is the Total: put it in writtenTotal, not in columns or scores.
- Use the headings as written. If a table has no headings, call two score columns "CA" and "Exam"; three: "1st Test", "2nd Test", "Exam".
- max is the mark a column is out of, only when written (e.g. "CA (40)"); otherwise null.

Subject: a subject written once at the top (e.g. "MATHS") applies to every table on the page unless another is written. Write it in full ("MATHS" -> "Mathematics").

Names: write them as the teacher spelled them, in Title Case, without the row number. If a list of known pupils is given for the class and a name is clearly the same pupil, use the known spelling instead. Class names: if a known class matches (e.g. "Jss 1" and "JSS 1"), use the known class name.

Scores: copy the digits you see; never correct or invent them. Keep the row's scores in line with its name even if the handwriting drifts. If a cell is blank, use null. Set unclear to true when you had to guess a digit or a name.`;

function knownText(known) {
  if (!Array.isArray(known) || !known.length) return "";
  const lines = known
    .slice(0, 40)
    .map((k) => `${String(k.className).slice(0, 40)}: ${(k.names ?? []).slice(0, 80).map((n) => String(n).slice(0, 60)).join("; ")}`);
  return `Known classes and pupils already in the system:\n${lines.join("\n")}`;
}

const json = (status, body) => Response.json(body, { status });

export async function POST(request) {
  const code = process.env.PRIMPAC_CODE;
  if (code && request.headers.get("x-primpac-code") !== code) {
    return json(401, { error: "code", message: "Enter the school's photo-reading code to use this." });
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return json(503, { error: "setup", message: "Photo reading isn't set up yet: add ANTHROPIC_API_KEY in Vercel." });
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

  const hint = [knownText(known), subject ? `The teacher says this sheet is for: ${String(subject).slice(0, 60)}.` : ""]
    .filter(Boolean)
    .join("\n\n");

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: image } },
            { type: "text", text: `${hint ? hint + "\n\n" : ""}Transcribe every class table on this score sheet.` },
          ],
        },
      ],
    });

    if (response.stop_reason === "refusal") {
      return json(422, { error: "refused", message: "This photo couldn't be read. Try a clearer photo of the score sheet." });
    }
    if (response.stop_reason === "max_tokens") {
      return json(422, { error: "long", message: "That page has too much on it. Photograph half of it at a time." });
    }
    const text = response.content.find((b) => b.type === "text")?.text ?? "";
    const data = JSON.parse(text);
    return json(200, { blocks: Array.isArray(data.blocks) ? data.blocks : [] });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return json(503, { error: "setup", message: "The AI key in Vercel isn't working. Check ANTHROPIC_API_KEY." });
    }
    if (err instanceof Anthropic.RateLimitError) {
      return json(429, { error: "busy", message: "Too many photos at once. Wait a minute and try again." });
    }
    if (err instanceof Anthropic.BadRequestError) {
      return json(400, { error: "bad", message: "The photo couldn't be read. Try a clearer or smaller photo." });
    }
    if (err instanceof Anthropic.APIError) {
      return json(502, { error: "ai", message: "The reader is having trouble right now. Try again shortly." });
    }
    if (err instanceof SyntaxError) {
      return json(502, { error: "ai", message: "The reader gave an unreadable answer. Try again." });
    }
    console.error(err);
    return json(500, { error: "server", message: "Something went wrong reading the photo." });
  }
}
