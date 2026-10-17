// Sert les médias des jeux et les exports générés.
//
// Les fichiers vivent hors de l'image web (volumes de stockage) : cette route
// est donc le point d'accès unique pour les icônes, les jaquettes, les
// captures, les QR codes et les stores UniStore.
//
//   /api/v1/assets/icons/<fichier>        → ICONS_PATH
//   /api/v1/assets/boxart/<fichier>       → SCREENSHOTS_PATH
//   /api/v1/assets/screenshots/<chemin>   → SCREENSHOTS_PATH
//   /api/v1/assets/qr/<fichier>           → DOCS_DIR/qr
//   /api/v1/assets/unistore/<fichier>     → DOCS_DIR/unistore
//   /api/v1/assets/docs/<chemin>          → DOCS_DIR
//
// Les URL correspondantes sont produites par l'admin (upload), le générateur
// et le service de forwarder, et sont toujours absolues (SITE_URL).

import { Hono, type Context } from "hono";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";

const CONTENT_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".md": "text/markdown; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".t3x": "application/octet-stream",
  ".tdx": "application/octet-stream",
  ".unistore": "application/octet-stream",
};

/** Répertoire racine des exports générés (QR, UniStore, markdown). */
function docsDir(): string {
  return (
    process.env.DOCS_DIR ||
    path.resolve(process.cwd(), "..", "..", "apps", "web", "public")
  );
}

/** Répertoire racine du stockage des médias. */
function storageDir(): string {
  return process.env.STORAGE_PATH || path.resolve(process.cwd(), "..", "..", "storage");
}

/** Table des buckets exposés (allowlist : aucune traversée possible hors racine). */
function bucketRoot(bucket: string): string | null {
  switch (bucket) {
    case "icons":
      return process.env.ICONS_PATH || path.join(storageDir(), "icons");
    case "boxart":
    case "screenshots":
      return process.env.SCREENSHOTS_PATH || path.join(storageDir(), "screenshots");
    case "qr":
      return path.join(docsDir(), "qr");
    case "unistore":
      return path.join(docsDir(), "unistore");
    case "docs":
      return docsDir();
    default:
      return null;
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function serve(c: Context, filePath: string) {
  const ext = path.extname(filePath).toLowerCase();
  c.header("Content-Type", CONTENT_TYPES[ext] || "application/octet-stream");
  c.header("Content-Length", String(fs.statSync(filePath).size));
  c.header("Cache-Control", "public, max-age=86400");
  c.header("X-Content-Type-Options", "nosniff");
  return c.body(Readable.toWeb(fs.createReadStream(filePath)) as unknown as ReadableStream);
}

export function createAssetRoutes() {
  const router = new Hono();

  router.get("/:bucket/:path{.+}", (c) => {
    const bucket = safeDecode(c.req.param("bucket"));
    const root = bucketRoot(bucket);
    if (!root) return c.json({ error: "Type d'asset inconnu" }, 404);

    const resolvedRoot = path.resolve(root);
    const resolved = path.resolve(resolvedRoot, safeDecode(c.req.param("path")));
    if (resolved !== resolvedRoot && !resolved.startsWith(resolvedRoot + path.sep)) {
      return c.json({ error: "Chemin invalide" }, 400);
    }

    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      return c.json({ error: "Fichier introuvable" }, 404);
    }

    return serve(c, resolved);
  });

  return router;
}
