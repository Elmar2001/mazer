#!/usr/bin/env node
/**
 * Minimal static file server for previewing the production export.
 *
 * `next start` does not support `output: "export"`, so `npm run start`
 * serves the `out/` directory with this dependency-free server instead.
 * Usage: node scripts/serve-static.mjs [dir]   (PORT env var, default 3000)
 */
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";

const root = resolve(process.argv[2] ?? "out");
const port = Number.parseInt(process.env.PORT ?? "3000", 10);

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Maps a URL path to a file inside `root`, or null (never escapes root). */
function resolveFile(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0] ?? "/");
  } catch {
    return null;
  }

  const candidate = normalize(join(root, decoded));
  if (candidate !== root && !candidate.startsWith(root + sep)) {
    return null;
  }

  for (const path of [candidate, join(candidate, "index.html"), `${candidate}.html`]) {
    if (isFile(path)) {
      return path;
    }
  }

  return null;
}

createServer((request, response) => {
  const file = resolveFile(request.url ?? "/");
  const target = file ?? resolveFile("/404.html");

  if (!target) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }

  response.writeHead(file ? 200 : 404, {
    "Content-Type": CONTENT_TYPES[extname(target)] ?? "application/octet-stream",
  });
  createReadStream(target).pipe(response);
}).listen(port, () => {
  console.log(`Serving ${root} at http://localhost:${port}`);
});
