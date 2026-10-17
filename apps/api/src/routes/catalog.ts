// API console (lecture seule) consommée par l'application 3DS/DSi et par le web.
//
// Contrat :
//   GET /v1/catalog?page=&limit=&since=&q=   catalogue paginé + révision
//   GET /v1/entries/:id                     une entrée (id, titleId ou slug)
//   GET /v1/search?q=&limit=                recherche
//   GET /v1/download/:file                  ROM (.nds/.dsi) ou forwarder (.cia)
//
// Toutes les réponses de catalogue portent un ETag et répondent 304 sur
// If-None-Match.

import { Hono, type Context } from "hono";
import type { PrismaClient } from "@nds-shop-homebrew/prisma";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { etagFor, storeMeta, toCatalogEntry, webName } from "../services/catalog.js";
import { clientIp } from "../lib/session.js";

const INCLUDE = {
  screenshots: { orderBy: { order: "asc" as const } },
  downloads: true,
  scripts: true,
};

/**
 * Index d'icône de chaque jeu : sa position dans la liste triée par titre.
 * C'est exactement l'ordre de l'atlas d'icônes (t3x) produit par le générateur.
 */
async function iconIndexMap(prisma: PrismaClient): Promise<Map<string, number>> {
  const games = await prisma.game.findMany({ select: { id: true }, orderBy: { title: "asc" } });
  return new Map(games.map((game, index) => [game.id, index]));
}

/** Ajoute l'index d'icône (atlas) à une entrée catalogue. */
function withIconIndex(entry: Record<string, unknown>, index: number | undefined) {
  return { ...entry, icon_index: index ?? -1, sheet_index: 0 };
}

const SEARCH_FIELDS = ["title", "author", "developer", "publisher", "genres", "categories", "titleId"];

function searchFilter(query: string) {
  return SEARCH_FIELDS.map((field) => ({ [field]: { contains: query } }));
}

function parseSince(raw?: string): Date | null {
  if (!raw) return null;
  const asNumber = Number(raw);
  if (raw.trim() !== "" && Number.isFinite(asNumber)) return new Date(asNumber);
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function jsonWithEtag(c: Context, body: unknown, cacheControl: string, etagSource: unknown = body) {
  const etag = etagFor(etagSource);
  if (c.req.header("if-none-match") === etag) {
    return c.body(null, 304, { ETag: etag, "Cache-Control": cacheControl });
  }
  c.header("ETag", etag);
  c.header("Cache-Control", cacheControl);
  return c.json(body as any);
}

function storageDirs(): string[] {
  const base = process.env.STORAGE_PATH || path.resolve(process.cwd(), "..", "..", "storage");
  return [
    ...(process.env.ROMS_PATH ? [process.env.ROMS_PATH] : []),
    ...(process.env.FORWARDER_PATH ? [process.env.FORWARDER_PATH] : []),
    path.join(base, "assets", "roms", "nds"),
    path.join(base, "assets", "roms"),
    path.join(base, "roms", "nds"),
    path.join(base, "roms"),
    path.join(base, "assets", "forwarder"),
    path.join(base, "forwarder"),
  ];
}

export function resolveDownloadPath(filename: string): string | null {
  for (const dir of storageDirs()) {
    const candidate = path.join(dir, filename);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

export function createCatalogRoutes(prisma: PrismaClient) {
  const router = new Hono();

  router.get("/catalog", async (c) => {
    const page = Math.max(1, Number(c.req.query("page") || 1) || 1);
    const limit = Math.min(200, Math.max(1, Number(c.req.query("limit") || 50) || 50));
    const since = parseSince(c.req.query("since"));
    const query = (c.req.query("q") || "").trim();

    const where: Record<string, unknown> = {};
    if (since) where.updatedAt = { gt: since };
    if (query) where.OR = searchFilter(query);

    const [total, games, maxRow, indexById] = await Promise.all([
      prisma.game.count({ where }),
      prisma.game.findMany({
        where,
        include: INCLUDE,
        orderBy: { title: "asc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.game.aggregate({ _max: { updatedAt: true } }),
      iconIndexMap(prisma),
    ]);

    const entries = games.map((game) => withIconIndex(toCatalogEntry(game), indexById.get(game.id)));
    // Révision en secondes : les clients console stockent la révision dans un
    // entier 32 bits, un horodatage en millisecondes ne tiendrait pas.
    const revision = maxRow._max.updatedAt ? Math.floor(maxRow._max.updatedAt.getTime() / 1000) : 0;

    return jsonWithEtag(
      c,
      { entries, page, limit, total, revision, generatedAt: new Date().toISOString(), store: storeMeta() },
      "public, max-age=60",
      { entries, page, limit, total, revision, store: storeMeta() },
    );
  });

  router.get("/entries/:id", async (c) => {
    const id = decodeURIComponent(c.req.param("id"));
    let game = await prisma.game.findFirst({
      where: { OR: [{ id }, { titleId: id }] },
      include: INCLUDE,
    });

    if (!game) {
      const all = await prisma.game.findMany({ include: INCLUDE });
      game = all.find((candidate) => webName(candidate.title) === id) ?? null;
    }

    if (!game) return c.json({ error: "Entrée introuvable" }, 404);
    const indexById = await iconIndexMap(prisma);
    return jsonWithEtag(
      c,
      withIconIndex(toCatalogEntry(game), indexById.get(game.id)),
      "public, max-age=60",
    );
  });

  router.get("/search", async (c) => {
    const query = (c.req.query("q") || "").trim();
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") || 50) || 50));
    if (!query) return c.json({ entries: [], total: 0, query });

    const where = { OR: searchFilter(query) };
    const [total, games, indexById] = await Promise.all([
      prisma.game.count({ where }),
      prisma.game.findMany({ where, include: INCLUDE, orderBy: { title: "asc" }, take: limit }),
      iconIndexMap(prisma),
    ]);

    return c.json({
      entries: games.map((game) => withIconIndex(toCatalogEntry(game), indexById.get(game.id))),
      total,
      query,
      limit,
    });
  });

  router.get("/download/:file", async (c) => {
    const filename = decodeURIComponent(c.req.param("file"));
    if (!filename || filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
      return c.json({ error: "Nom de fichier invalide" }, 400);
    }

    const filePath = resolveDownloadPath(filename);
    if (!filePath) return c.json({ error: "Fichier introuvable" }, 404);

    // Journalise le téléchargement (au mieux : ne bloque pas l'envoi).
    void prisma.downloadLog
      .create({
        data: {
          game: filename,
          title: c.req.query("title") || null,
          userAgent: c.req.header("user-agent") || "unknown",
          ip: clientIp(c),
        },
      })
      .catch((err) => console.error("trackDownload:", err));

    const stat = fs.statSync(filePath);
    const headers: Record<string, string> = {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=31536000, immutable",
    };

    const range = c.req.header("range");
    const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;

    if (match) {
      let start = match[1] ? parseInt(match[1], 10) : 0;
      let end = match[2] ? parseInt(match[2], 10) : stat.size - 1;
      if (Number.isNaN(start)) start = 0;
      if (Number.isNaN(end) || end >= stat.size) end = stat.size - 1;

      if (start >= stat.size || start > end) {
        return c.body(null, 416, { "Content-Range": `bytes */${stat.size}` });
      }

      headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
      headers["Content-Length"] = String(end - start + 1);
      const stream = Readable.toWeb(fs.createReadStream(filePath, { start, end })) as unknown as ReadableStream;
      return new Response(stream, { status: 206, headers });
    }

    headers["Content-Length"] = String(stat.size);
    const stream = Readable.toWeb(fs.createReadStream(filePath)) as unknown as ReadableStream;
    return new Response(stream, { status: 200, headers });
  });

  return router;
}
