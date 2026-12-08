import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const OUT_DIR = path.resolve(process.cwd(), "out");
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

function resolveFile(reqPath) {
  const clean = reqPath.split("?")[0].replace(/^\/+/, "");
  const candidates = [
    path.join(OUT_DIR, clean || "index.html"),
    path.join(OUT_DIR, `${clean}.html`),
    path.join(OUT_DIR, clean, "index.html"),
  ];
  for (const file of candidates) {
    if (file.startsWith(OUT_DIR) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      return file;
    }
  }
  return path.join(OUT_DIR, "404.html");
}

const server = http.createServer((req, res) => {
  const filePath = resolveFile(req.url || "/");
  const ext = path.extname(filePath);
  const status = filePath.endsWith("404.html") && req.url !== "/404" ? 404 : 200;
  res.writeHead(status, {
    "Content-Type": MIME[ext] || "application/octet-stream",
  });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Serving static export on http://127.0.0.1:${PORT}`);
});
