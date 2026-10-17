// Base de métadonnées NDS indexée par serial (banner, jaquettes, captures).
//
// Le jeu de données vit hors base, sur disque. Racine configurable via
// `NDSDB_PATH`.

import { Hono, type Context } from "hono";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";

const NS = "/api/v1/ndsdb";
const SERIAL_RE = /^[A-Za-z0-9-]{1,20}$/;
const NUM_RE = /^\d{1,4}$/;
const IMAGE_TYPES = ["banner", "icon", "front_boxart", "back_boxart", "top_image"];

function dbBase(): string {
  return process.env.NDSDB_PATH || path.resolve(process.cwd(), "data", "ndsdb", "base");
}

function baseUrl(c: Context): string {
  const proto = c.req.header("x-forwarded-proto")?.split(",")[0].trim() || "https";
  const host = c.req.header("x-forwarded-host") || c.req.header("host") || "localhost";
  return `${proto}://${host}`;
}

function serialPath(serial: string): string {
  const safe = SERIAL_RE.test(serial) ? serial.toUpperCase() : "__invalid_serial__";
  return path.join(dbBase(), safe);
}

function readdirSafe(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

function mediaUrls(serialPathValue: string, serial: string, base: string) {
  const media: any = {
    banner: `${base}${NS}/images/${serial}/banner`,
    icon: `${base}${NS}/images/${serial}/icon`,
    front_boxart: `${base}${NS}/images/${serial}/front_boxart`,
    back_boxart: `${base}${NS}/images/${serial}/back_boxart`,
    screenshots: { compiled: [] as string[], uncompiled: { upper: [] as string[], lower: [] as string[] } },
    thumbnails: [] as string[],
  };

  media.screenshots.compiled = readdirSafe(path.join(serialPathValue, "screenshots"))
    .filter((f) => f.startsWith("screenshot_"))
    .sort()
    .map((f) => `${base}${NS}/screenshots/${serial}/screen/${f.match(/\d+/)?.[0]}`);

  for (const file of readdirSafe(path.join(serialPathValue, "screenshots_uncompiled"))) {
    const match = file.match(/screenshot_(\d+)_(upper|lower)\.jpg/);
    if (!match) continue;
    const type = match[2] === "upper" ? "upper" : "lower";
    media.screenshots.uncompiled[type].push(
      `${base}${NS}/screenshots/${serial}/screen_u/${match[1]}/${match[2][0]}`,
    );
  }
  media.screenshots.uncompiled.upper.sort();
  media.screenshots.uncompiled.lower.sort();

  media.thumbnails = readdirSafe(path.join(serialPathValue, "thumbnails"))
    .filter((f) => f.startsWith("thumbnail_"))
    .sort()
    .map((f) => `${base}${NS}/thumbnails/${serial}/thumb/${f.match(/\d+/)?.[0]}`);

  return media;
}

function serveFile(c: Context, filePath: string, contentType: string) {
  const stream = Readable.toWeb(fs.createReadStream(filePath)) as unknown as ReadableStream;
  c.header("Content-Type", contentType);
  c.header("Content-Length", String(fs.statSync(filePath).size));
  c.header("Cache-Control", "public, max-age=86400");
  return c.body(stream);
}

export function createNdsdbRoutes() {
  const router = new Hono();

  router.get("/version", (c) => c.json({ version: "1.0.0" }));

  router.get("/stats/stats", (c) => {
    const serials = readdirSafe(dbBase()).filter(
      (s) => s !== "Example" && fs.statSync(path.join(dbBase(), s)).isDirectory(),
    );
    return c.json({ total: serials.length, categories: { base: serials.length } });
  });

  router.get("/stats/category/:category", (c) => {
    if (c.req.param("category") !== "base") {
      return c.json({ error: "Invalid category", validCategories: ["base"] }, 400);
    }
    const serials = readdirSafe(dbBase())
      .filter((s) => s !== "Example" && fs.statSync(path.join(dbBase(), s)).isDirectory())
      .sort();
    if (!serials.length) return c.json({ error: "No titles found" }, 404);
    return c.json({ category: "base", count: serials.length, serials });
  });

  router.get("/metadata/:serial/meta/:meta", (c) => {
    const sp = serialPath(c.req.param("serial"));
    if (!fs.existsSync(sp)) return c.json({ error: "Serial not found" }, 404);
    const meta = JSON.parse(fs.readFileSync(path.join(sp, "meta.json"), "utf-8"));
    const field = c.req.param("meta");
    if (meta[field] === undefined) {
      return c.json({ error: "Metadata field not found", availableFields: Object.keys(meta) }, 404);
    }
    return c.json(meta[field]);
  });

  router.get("/metadata/:serial", (c) => {
    const serial = c.req.param("serial");
    const sp = serialPath(serial);
    if (!fs.existsSync(sp)) return c.json({ error: "Serial not found" }, 404);
    const meta = JSON.parse(fs.readFileSync(path.join(sp, "meta.json"), "utf-8"));
    return c.json({ ...meta, media: mediaUrls(sp, serial.toUpperCase(), baseUrl(c)) });
  });

  router.get("/images/:serial/:type", (c) => {
    const sp = serialPath(c.req.param("serial"));
    if (!fs.existsSync(sp)) return c.json({ error: "Serial not found" }, 404);
    const type = c.req.param("type");
    if (!IMAGE_TYPES.includes(type)) {
      return c.json({ error: "Invalid type", validTypes: IMAGE_TYPES }, 400);
    }
    const filePath = path.join(sp, `${type}.jpg`);
    if (!fs.existsSync(filePath)) return c.json({ error: "Image not found" }, 404);
    return serveFile(c, filePath, "image/jpeg");
  });

  router.get("/screenshots/:serial/screens", (c) => {
    const serial = c.req.param("serial");
    const sp = serialPath(serial);
    if (!fs.existsSync(sp)) return c.json({ error: "Serial not found" }, 404);
    const base = baseUrl(c);
    const shots = readdirSafe(path.join(sp, "screenshots"))
      .filter((f) => f.startsWith("screenshot_") && f.endsWith(".jpg"))
      .sort()
      .map((f) => `${base}${NS}/screenshots/${serial}/screen/${f.match(/\d+/)?.[0]}`);
    return c.json({ count: shots.length, screenshots: shots });
  });

  router.get("/screenshots/:serial/screen_u", (c) => {
    const serial = c.req.param("serial");
    const sp = serialPath(serial);
    if (!fs.existsSync(sp)) return c.json({ error: "Serial not found" }, 404);
    const base = baseUrl(c);
    const shots: any = { upper: [], lower: [] };
    for (const file of readdirSafe(path.join(sp, "screenshots_uncompiled"))) {
      const match = file.match(/screenshot_(\d+)_(upper|lower)\.jpg/);
      if (!match) continue;
      const type = match[2] === "upper" ? "upper" : "lower";
      shots[type].push({
        number: parseInt(match[1], 10),
        url: `${base}${NS}/screenshots/${serial}/screen_u/${match[1]}/${match[2][0]}`,
      });
    }
    shots.upper.sort((a: any, b: any) => a.number - b.number);
    shots.lower.sort((a: any, b: any) => a.number - b.number);
    return c.json({
      count: {
        upper: shots.upper.length,
        lower: shots.lower.length,
        total: shots.upper.length + shots.lower.length,
      },
      screenshots: shots,
    });
  });

  router.get("/screenshots/:serial/screen_u/:num/:screen", (c) => {
    const num = c.req.param("num");
    if (!NUM_RE.test(num)) return c.json({ error: "Invalid number" }, 400);
    const sp = serialPath(c.req.param("serial"));
    if (!fs.existsSync(sp)) return c.json({ error: "Serial not found" }, 404);
    const screen = c.req.param("screen") === "u" ? "upper" : "lower";
    const filePath = path.join(sp, "screenshots_uncompiled", `screenshot_${num}_${screen}.jpg`);
    if (!fs.existsSync(filePath)) return c.json({ error: "Screenshot not found" }, 404);
    return serveFile(c, filePath, "image/jpeg");
  });

  router.get("/screenshots/:serial/screen/:num", (c) => {
    const num = c.req.param("num");
    if (!NUM_RE.test(num)) return c.json({ error: "Invalid number" }, 400);
    const sp = serialPath(c.req.param("serial"));
    if (!fs.existsSync(sp)) return c.json({ error: "Serial not found" }, 404);
    const filePath = path.join(sp, "screenshots", `screenshot_${num}.jpg`);
    if (!fs.existsSync(filePath)) return c.json({ error: "Screenshot not found" }, 404);
    return serveFile(c, filePath, "image/jpeg");
  });

  router.get("/thumbnails/:serial/thumbs", (c) => {
    const serial = c.req.param("serial");
    const sp = serialPath(serial);
    if (!fs.existsSync(sp)) return c.json({ error: "Serial not found" }, 404);
    const base = baseUrl(c);
    const thumbs = readdirSafe(path.join(sp, "thumbnails"))
      .filter((f) => f.startsWith("thumbnail_") && f.endsWith(".jpg"))
      .sort()
      .map((f) => `${base}${NS}/thumbnails/${serial}/thumb/${f.match(/\d+/)?.[0]}`);
    return c.json({ count: thumbs.length, thumbnails: thumbs });
  });

  router.get("/thumbnails/:serial/thumb/:num", (c) => {
    const num = c.req.param("num");
    if (!NUM_RE.test(num)) return c.json({ error: "Invalid number" }, 400);
    const sp = serialPath(c.req.param("serial"));
    if (!fs.existsSync(sp)) return c.json({ error: "Serial not found" }, 404);
    const filePath = path.join(sp, "thumbnails", `thumbnail_${num}.jpg`);
    if (!fs.existsSync(filePath)) return c.json({ error: "Thumbnail not found" }, 404);
    return serveFile(c, filePath, "image/jpeg");
  });

  router.get("/uptimes/uptime", (c) => {
    const s = Math.floor(process.uptime());
    const days = Math.floor(s / 86400);
    const hours = Math.floor((s % 86400) / 3600);
    const minutes = Math.floor((s % 3600) / 60);
    return c.json({
      uptime_seconds: s,
      uptime_string: `${days}d ${hours}h ${minutes}m ${s % 60}s`,
    });
  });

  return router;
}
