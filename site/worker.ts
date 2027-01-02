// Two kinds of files come through here: the videos, and the speech engine of the editor.
// Cloudflare's static files ignore Range requests, and Safari doesn't play a video without them.
declare class IdentityTransformStream extends TransformStream<Uint8Array, Uint8Array> {}
interface Env { ASSETS: { fetch(request: Request): Promise<Response> } }

// The editor's speech engine is over Cloudflare's limit for one file, so build.sh cuts it in two.
async function whole(request: Request, env: Env): Promise<Response> {
  const halves = await Promise.all([1, 2].map((n) => env.ASSETS.fetch(new Request(`${request.url.split("?")[0]}.${n}`, { method: request.method }))));
  if (halves.some((h) => h.status !== 200)) return halves.find((h) => h.status !== 200)!;
  const headers = new Headers(halves[0]!.headers), tag = `"${halves.map((h) => (h.headers.get("ETag") ?? "").replace(/^W\/|"/g, "")).join("-")}"`;
  headers.set("Content-Type", "application/wasm"); headers.set("ETag", tag); headers.delete("Content-Length");
  if ((request.headers.get("If-None-Match") ?? "").includes(tag)) return new Response(null, { status: 304, headers });
  if (request.method === "HEAD") return new Response(null, { headers });
  // This kind passes the bytes on without running any code for them.
  const { readable, writable } = new IdentityTransformStream();
  void (async () => { for (const h of halves) await h.body!.pipeTo(writable, { preventClose: true }); await writable.close(); })().catch((e) => writable.abort(e));
  return new Response(readable, { headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (/^\/edit\/ort\/[^/]+\.wasm$/.test(new URL(request.url).pathname) && /^(GET|HEAD)$/.test(request.method)) return whole(request, env);
    const file = await env.ASSETS.fetch(request);
    if (file.status !== 200 || !/^(GET|HEAD)$/.test(request.method)) return file;
    const headers = new Headers(file.headers);
    headers.set("Accept-Ranges", "bytes"); headers.set("Cache-Control", "public, max-age=86400"); headers.set("X-Content-Type-Options", "nosniff");
    const wanted = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") ?? ""), kept = request.headers.get("If-Range");
    if (request.method === "HEAD" || !wanted || (!wanted[1] && !wanted[2]) || (kept && kept !== file.headers.get("ETag"))) return new Response(file.body, { headers });
    const all = await file.arrayBuffer(), size = all.byteLength;
    // "bytes=-500" asks for the last 500.
    const from = wanted[1] ? +wanted[1] : Math.max(0, size - +wanted[2]!), to = wanted[1] && wanted[2] ? Math.min(+wanted[2], size - 1) : size - 1;
    if (from >= size || from > to) { headers.set("Content-Range", `bytes */${size}`); return new Response(null, { status: 416, headers }); }
    headers.set("Content-Range", `bytes ${from}-${to}/${size}`); headers.set("Content-Length", String(to - from + 1));
    return new Response(all.slice(from, to + 1), { status: 206, headers });
  },
};
