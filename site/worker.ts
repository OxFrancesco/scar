// Cloudflare's static files ignore Range requests, and Safari doesn't play a video without them. Only /videos/ comes through here.
interface Env { ASSETS: { fetch(request: Request): Promise<Response> } }

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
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
