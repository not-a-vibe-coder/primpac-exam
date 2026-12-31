// Vercel function: short result links (primpac-exam.vercel.app/pacific-pleasance-482913).
// Each student's report card is saved as a private file in Vercel Blob; the link only holds
// the student's name and a random number. Sharing a student again overwrites the same file,
// so a link already sent to a parent shows the corrected scores.
//
// Needs a Blob store connected to the project (Vercel → Storage → Blob), which adds
// BLOB_READ_WRITE_TOKEN. Optional: PRIMPAC_CODE, as for photo reading.

import { put, get } from "@vercel/blob";

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*-\d{6}$/;
const MAX_BYTES = 40_000;
const json = (status, body) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const path = (id) => `results/${id}.json`;

const slug = (name) =>
  String(name ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "") || "result";

const randomDigits = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
const randomKey = () => [...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(16).padStart(2, "0")).join("");

// The store's credentials: Vercel adds BLOB_READ_WRITE_TOKEN (or a custom-prefixed copy of it)
// or, for newer stores, BLOB_STORE_ID with the deployment's own sign-in (OIDC).
function credentials() {
  const env = process.env;
  if (env.BLOB_READ_WRITE_TOKEN) return {};
  const token = Object.values(env).find((v) => typeof v === "string" && v.startsWith("vercel_blob_rw_"));
  if (token) return { token };
  if (env.BLOB_STORE_ID) return {};
  const storeKey = Object.keys(env).find((k) => /BLOB.*STORE_ID$|STORE_ID$/.test(k) && /^store_/.test(env[k] ?? ""));
  if (storeKey) return { storeId: env[storeKey] };
  return null;
}
// Names (never values) of settings that look like storage, to help set-up.
const storageNames = () => Object.keys(process.env).filter((k) => /BLOB|STORE/i.test(k)).sort();

async function read(id) {
  const res = await get(path(id), { access: "private", useCache: false, ...credentials() });
  if (!res?.stream) return null;
  return JSON.parse(await new Response(res.stream).text());
}

const ready = () => credentials() !== null;
const notReady = () => json(503, { error: "setup", found: storageNames() });

// A parent opening a link.
export async function GET(request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!ID.test(id)) return json(404, { error: "missing" });
  if (!ready()) return notReady();
  try {
    const saved = await read(id);
    return saved?.data ? json(200, { data: saved.data }) : json(404, { error: "missing" });
  } catch (err) {
    console.error(err);
    return json(502, { error: "store", detail: String(err?.message ?? err).slice(0, 200) });
  }
}

// The school saving (or updating) a student's result. An update must carry the key that
// was handed out when the link was made, so nobody else can change a result.
export async function POST(request) {
  const code = process.env.PRIMPAC_CODE;
  if (code && request.headers.get("x-primpac-code") !== code) return json(401, { error: "code" });
  if (!ready()) return notReady();

  const raw = await request.text();
  if (raw.length > MAX_BYTES) return json(413, { error: "big" });
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: "bad" });
  }
  const { data, id, key, claim } = body ?? {};
  if (!data || typeof data !== "object" || typeof data.name !== "string" || !Array.isArray(data.rows)) return json(400, { error: "bad" });

  try {
    let useId = null;
    let useKey = null;
    if (typeof id === "string" && ID.test(id)) {
      // A failed read must not turn into a brand-new link: let it fail and be tried again.
      const saved = await read(id);
      if (saved && typeof key === "string" && key && saved.key === key) [useId, useKey] = [id, key];
      // A link already sent to a parent, pasted back in by the school: anyone holding the
      // school code may update it. Without a school code nobody can, so say so.
      else if (saved && claim === true) {
        if (!code) return json(403, { error: "needcode" });
        [useId, useKey] = [id, saved.key];
      }
    }
    if (!useId) {
      for (let tries = 0; tries < 5 && !useId; tries++) {
        const candidate = `${slug(data.name)}-${randomDigits()}`;
        if (!(await read(candidate).catch(() => null))) useId = candidate;
      }
      if (!useId) return json(503, { error: "busy" });
      useKey = randomKey();
    }
    await put(path(useId), JSON.stringify({ key: useKey, data, saved: Date.now() }), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      ...credentials(),
    });
    return json(200, { id: useId, key: useKey });
  } catch (err) {
    console.error(err);
    return json(502, { error: "store", detail: String(err?.message ?? err).slice(0, 200) });
  }
}
