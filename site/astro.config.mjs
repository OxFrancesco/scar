import { createHash } from "node:crypto";
import { appendFile, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";

/** Adds the content security policy to _headers, with the hash of every script that stands in the pages themselves. */
const policy = {
  name: "policy",
  hooks: {
    "astro:build:done": async ({ dir }) => {
      const pages = await Promise.all(["index.html", "404.html"].map((f) => readFile(fileURLToPath(new URL(f, dir)), "utf8")));
      const hashes = new Set(pages.flatMap((p) => [...p.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(([, code]) => `'sha256-${createHash("sha256").update(code).digest("base64")}'`)));
      const rules = ["default-src 'none'", `script-src 'self' ${[...hashes].join(" ")}`, "style-src 'self' 'unsafe-inline'", "img-src 'self'", "font-src 'self'", "media-src 'self'", "connect-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"];
      await appendFile(fileURLToPath(new URL("_headers", dir)), `  Content-Security-Policy: ${rules.join("; ")}\n`);
    },
  },
};

export default defineConfig({
  site: "https://scar.buddytools.org",
  devToolbar: { enabled: false },
  integrations: [policy],
  // One page, so its styles go into the HTML and nothing blocks the first picture.
  build: { inlineStylesheets: "always" },
});
