// Videos live in Vercel Blob (file storage), not in the database: phones upload straight to Blob with a
// short-lived permission from the server, and the database only keeps the video's address.
// Needs BLOB_READ_WRITE_TOKEN (Vercel › Storage › Blob › connect the store to this project). Without it,
// videos keep being stored in the database as before.
import { q } from "./db.js";

export const blobOn = () => !!process.env.BLOB_READ_WRITE_TOKEN;
// A video address in Blob: https://<store>.public.blob.vercel-storage.com/videos/...
export const BLOB_RE = /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/videos\/[A-Za-z0-9._\-\/]{1,200}$/;
export const VIDEO_URL_RE = /^(\/api\/media\?id=[0-9a-f-]{36}|https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/videos\/[A-Za-z0-9._\-\/]{1,200})$/;

const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm", "video/x-m4v"];

// The permission the phone uses to upload one video (valid 1 hour, videos only, 500 MB at most).
export async function blobClientToken(user, pathname) {
  const { generateClientTokenFromReadWriteToken } = await import("@vercel/blob/client");
  // The phone names the file (videos/<agent>-<time>.mp4); the permission is for exactly that name, videos only.
  const path = String(pathname || "");
  if (!/^videos\/[a-z0-9-]{1,60}\.(mp4|mov|webm|m4v)$/.test(path)) throw Object.assign(new Error("Invalid video name."), { status: 400 });
  const clientToken = await generateClientTokenFromReadWriteToken({
    token: process.env.BLOB_READ_WRITE_TOKEN, pathname: path, allowedContentTypes: VIDEO_TYPES,
    maximumSizeInBytes: 500 * 1024 * 1024, validUntil: Date.now() + 3600e3, addRandomSuffix: true, cacheControlMaxAge: 31536000
  });
  return { clientToken, pathname: path };
}

// One-time move: every video stored in the database goes to Blob; homes, offers and settings point to the new
// address, and the database pieces are deleted. Old links keep working (they redirect to Blob).
export async function moveVideosToBlob({ maxSeconds = 180 } = {}) {
  if (!blobOn()) return { moved: 0, skipped: "no BLOB_READ_WRITE_TOKEN" };
  await q("alter table media add column if not exists url text");
  const { put } = await import("@vercel/blob");
  const t0 = Date.now();
  const { rows } = await q("select id, mime, parts from media where parts > 0 and url is null order by created_at");
  let moved = 0;
  for (const m of rows) {
    if ((Date.now() - t0) / 1000 > maxSeconds) break; // the rest moves on the next deploy
    const bufs = [];
    for (let n = 0; n < m.parts; n++) { const { rows: [p] } = await q("select data from media_parts where media_id = $1 and n = $2", [m.id, n]); if (p) bufs.push(p.data); }
    const ext = m.mime === "video/quicktime" ? "mov" : m.mime === "video/webm" ? "webm" : "mp4";
    // Never hold up a deploy: each video gets at most 2 minutes, and the whole move stops after maxSeconds.
    const left = Math.max(10, maxSeconds - (Date.now() - t0) / 1000), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), Math.min(120, left) * 1000);
    let r;
    try { r = await put(`videos/moved-${m.id}.${ext}`, Buffer.concat(bufs), { access: "public", contentType: m.mime, token: process.env.BLOB_READ_WRITE_TOKEN, addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 31536000, abortSignal: ctl.signal }); }
    finally { clearTimeout(timer); }
    const old = "/api/media?id=" + m.id;
    for (const t of ["listings", "offers", "settings"]) await q(`update ${t} set data = replace(data::text, $1, $2)::jsonb where data::text like '%' || $1 || '%'`, [old, r.url]);
    await q("update media set url = $2 where id = $1", [m.id, r.url]);
    await q("delete from media_parts where media_id = $1", [m.id]);
    moved++;
  }
  return { moved, left: rows.length - moved };
}
