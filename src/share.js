// Sheet links: the whole sheet is compressed into the part of the URL after "#", so a
// teacher can send a link instead of a file. Browsers never send the "#…" part to the
// server, so the scores only travel inside the message itself.

const PREFIX = "get=";
const VERSION = "1";

const toB64url = (bytes) => {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (s) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function pipe(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

// Keep only what a sheet needs; short keys keep the link small.
function pack(s) {
  return {
    i: s.id,
    sc: s.school,
    c: s.className,
    su: s.subject,
    t: s.term,
    se: s.session,
    te: s.teacher,
    u: s.updated,
    co: s.columns.map((c) => [c.id, c.name, c.max]),
    st: s.students.map((st) => [st.id, st.name, s.columns.map((c) => st.scores[c.id] ?? null)]),
  };
}
function unpack(p) {
  const columns = p.co.map(([id, name, max]) => ({ id, name, max }));
  return {
    id: p.i,
    school: p.sc ?? "",
    className: p.c ?? "",
    subject: p.su ?? "",
    term: p.t ?? "First Term",
    session: p.se ?? "",
    teacher: p.te ?? "",
    updated: p.u ?? Date.now(),
    printOrder: "entered",
    columns,
    students: p.st.map(([id, name, vals]) => ({
      id,
      name,
      scores: Object.fromEntries(columns.map((c, j) => [c.id, vals[j] ?? null])),
    })),
  };
}

export async function sheetLink(sheet, base = location.origin + location.pathname) {
  const bytes = new TextEncoder().encode(JSON.stringify(pack(sheet)));
  const packed = await pipe(bytes, new CompressionStream("deflate-raw"));
  return `${base}#${PREFIX}${VERSION}.${toB64url(packed)}`;
}

export async function decodeLinkData(data) {
  const [ver, body] = data.split(".");
  if (ver !== VERSION || !body) throw new Error("unknown link version");
  const bytes = await pipe(fromB64url(body), new DecompressionStream("deflate-raw"));
  const sheet = unpack(JSON.parse(new TextDecoder().decode(bytes)));
  if (!sheet.id || !sheet.columns.length) throw new Error("bad sheet");
  return sheet;
}

// Pull every sheet link out of pasted text (a WhatsApp message may hold several, with chat text around them).
export function findLinkData(text) {
  return [...text.matchAll(/#get=([0-9]+\.[A-Za-z0-9_-]+)/g)].map((m) => m[1]);
}

export const hashData = (hash) => (hash.startsWith(`#${PREFIX}`) ? hash.slice(1 + PREFIX.length) : null);

// ---------------- Result links (one student's report card) ----------------
// The finished report card's data, compressed after "#r=", for sending to a parent.
const RESULT = "r=";

export async function resultLink(data, base = location.origin + location.pathname) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const packed = await pipe(bytes, new CompressionStream("deflate-raw"));
  return `${base}#${RESULT}${VERSION}.${toB64url(packed)}`;
}

export async function decodeResult(data) {
  const [ver, body] = data.split(".");
  if (ver !== VERSION || !body) throw new Error("unknown link version");
  const bytes = await pipe(fromB64url(body), new DecompressionStream("deflate-raw"));
  const d = JSON.parse(new TextDecoder().decode(bytes));
  if (!d.name || !Array.isArray(d.rows)) throw new Error("bad result");
  return d;
}

export const resultHash = (hash) => (hash.startsWith(`#${RESULT}`) ? hash.slice(1 + RESULT.length) : null);
