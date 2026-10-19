import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import path from "node:path";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@nds-shop-homebrew/prisma";
import { convertRomToCia } from "./services/forwarder.service.js";
import { defaultOutDir, generateCatalog } from "./scripts/generate.js";
import { createCatalogRoutes } from "./routes/catalog.js";
import { createStorefrontRoutes } from "./routes/storefront.js";
import { createAuthRoutes } from "./routes/auth.js";
import { createNdsdbRoutes } from "./routes/ndsdb.js";
import { createSiteRoutes } from "./routes/site.js";
import { createRateLimiter } from "./lib/rateLimit.js";
import { createAssetRoutes } from "./routes/assets.js";

const app = new Hono();
const prisma = new PrismaClient();

const PUBLIC_URL = process.env.SITE_URL || "https://db-nds-shop.fr";

app.use("/*", cors());

app.get("/", (c) => c.text("NDS-Shop API is running"));

// Médias et exports générés (icônes, jaquettes, QR, UniStore). Monté avant le
// limiteur : une page de catalogue déclenche beaucoup de requêtes d'images.
app.route("/api/v1/assets", createAssetRoutes());

// Garde-fou global généreux (les gros téléchargements restent possibles).
app.use("/api/*", createRateLimiter({ windowMs: 60 * 1000, max: 600 }));

// API console (catalogue, recherche, téléchargement) — consommée par le web et
// par l'application 3DS/DSi.
app.route("/api/v1", createCatalogRoutes(prisma));

// API publique du site : stats, demandes, favoris, équipe, Discord.
app.route("/api/v1", createStorefrontRoutes(prisma));

// Authentification Discord (OAuth2) du site.
app.route("/api/v1/auth", createAuthRoutes());

// Base de métadonnées NDS par serial.
app.route("/api/v1/ndsdb", createNdsdbRoutes());

// Flux RSS et sitemap, servis à la racine du domaine (lien du pied de page).
app.route("/", createSiteRoutes(prisma));

// ─────────────────────────────────────────────────────────────────────────────
// Génération du catalogue (fiches, jeux, QR, atlas, db.txt)
// ─────────────────────────────────────────────────────────────────────────────

let isBuildingUnistore = false;
const buildState: {
  running: boolean;
  status: "none" | "running" | "success" | "failed";
  log: string;
  startedAt: string | null;
  finishedAt: string | null;
} = {
  running: false,
  status: "none",
  log: "",
  startedAt: null,
  finishedAt: null,
};

app.post("/api/build/unistore", async (c) => {
  if (isBuildingUnistore) {
    return c.json({ error: "Une génération de catalogue est déjà en cours." }, 409);
  }

  isBuildingUnistore = true;
  buildState.running = true;
  buildState.status = "running";
  buildState.log = "";
  buildState.startedAt = new Date().toISOString();
  buildState.finishedAt = null;

  const append = (message: string) => {
    buildState.log += `${message}\n`;
  };

  generateCatalog({
    outDir: process.env.DOCS_DIR || defaultOutDir(),
    client: prisma,
    onLog: append,
  })
    .then(() => {
      buildState.status = "success";
      append("Génération du catalogue terminée.");
    })
    .catch((error) => {
      buildState.status = "failed";
      append(`Échec : ${error instanceof Error ? error.message : String(error)}`);
      console.error("[API] Échec de la génération du catalogue :", error);
    })
    .finally(() => {
      isBuildingUnistore = false;
      buildState.running = false;
      buildState.finishedAt = new Date().toISOString();
    });

  return c.json({ success: true, message: "Génération du catalogue lancée en tâche de fond." });
});

app.get("/api/build/status", (c) =>
  c.json({
    running: buildState.running,
    status: buildState.status,
    log: buildState.log.slice(-20000),
    startedAt: buildState.startedAt,
    finishedAt: buildState.finishedAt,
  }),
);

app.get("/api/games", async (c) => {
  try {
    const games = await prisma.game.findMany({
      include: {
        screenshots: { orderBy: { order: "asc" } },
        downloads: true,
        scripts: true,
      },
    });

    const serialized = games.map((game) => ({
      ...game,
      downloads: game.downloads.map((d) => ({
        ...d,
        size: d.size != null ? Number(d.size) : null,
      })),
    }));

    return c.json(serialized);
  } catch (error) {
    console.error("Error fetching games:", error);
    return c.json({ error: "Failed to fetch games" }, 500);
  }
});

app.get("/api/games/:identifier", async (c) => {
  const identifier = c.req.param("identifier");
  try {
    const game = await prisma.game.findFirst({
      where: {
        OR: [
          { id: identifier },
          { titleId: identifier },
          { title: identifier },
        ],
      },
      include: {
        screenshots: { orderBy: { order: "asc" } },
        downloads: true,
        scripts: true,
      },
    });

    if (!game) {
      return c.json({ error: "Game not found" }, 404);
    }

    return c.json({
      ...game,
      downloads: game.downloads.map((d) => ({
        ...d,
        size: d.size != null ? Number(d.size) : null,
      })),
    });
  } catch (error) {
    console.error(`Error fetching game ${identifier}:`, error);
    return c.json({ error: "Failed to fetch game" }, 500);
  }
});

app.post("/api/games/:id/generate-cia", async (c) => {
  const id = c.req.param("id");
  try {
    const game = await prisma.game.findFirst({
      where: {
        OR: [
          { id },
          { titleId: id },
          { title: id },
        ],
      },
      include: { downloads: true },
    });

    if (!game) {
      return c.json({ error: "Game not found" }, 404);
    }

    const ndsDownload = game.downloads.find((d) =>
      /\.(nds|dsi)$/i.test(d.filename)
    );

    if (!ndsDownload) {
      return c.json({ error: "Aucun fichier .nds associé à ce jeu" }, 400);
    }

    const baseStorage =
      process.env.STORAGE_PATH ||
      process.env.STORAGE_DIR ||
      path.resolve(process.cwd(), "..", "storage");

    const candidatePaths = [
      ...(process.env.ROMS_PATH ? [path.join(process.env.ROMS_PATH, ndsDownload.filename)] : []),
      path.join(baseStorage, "assets", "roms", "nds", ndsDownload.filename),
      path.join(baseStorage, "assets", "roms", ndsDownload.filename),
      path.join(baseStorage, "roms", "nds", ndsDownload.filename),
      path.join(baseStorage, "roms", ndsDownload.filename),
      path.join(baseStorage, ndsDownload.filename),
    ];

    const romPath = candidatePaths.find((p) => existsSync(p));

    if (!romPath) {
      console.error(`[API] ROM introuvable. Chemins inspectés :`, candidatePaths);
      return c.json(
        {
          error: `Fichier ROM manquant sur le serveur : ${ndsDownload.filename}`,
          checkedPaths: candidatePaths,
        },
        404
      );
    }

    const romBuffer = readFileSync(romPath);
    
    const ciaOutputDir =
      process.env.FORWARDER_PATH ||
      path.join(baseStorage, "assets", "roms", "cia");

    mkdirSync(ciaOutputDir, { recursive: true });

    const { outPath, tid, size } = await convertRomToCia(
      romBuffer,
      ndsDownload.filename,
      { outputDir: ciaOutputDir }
    );

    const ciaFileName = path.basename(outPath);
    // Le .cia est servi par la route de téléchargement (FORWARDER_PATH), pas par
    // un dossier `assets/roms/cia` que l'API n'expose pas.
    const publicUrl = `${PUBLIC_URL}/api/v1/download/${encodeURIComponent(ciaFileName)}`;

    const existingDownload = game.downloads.find(
      (d) => d.type === "cia" || d.filename === ciaFileName
    );

    if (existingDownload) {
      await prisma.gameDownload.update({
        where: { id: existingDownload.id },
        data: { size: BigInt(size), url: publicUrl },
      });
    } else {
      await prisma.gameDownload.create({
        data: {
          id: randomUUID(),
          gameId: game.id,
          filename: ciaFileName,
          url: publicUrl,
          size: BigInt(size),
          type: "cia",
        },
      });
    }

    return c.json({
      success: true,
      tid,
      filename: ciaFileName,
      url: publicUrl,
      size,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Erreur interne";
    console.error("Erreur generate-cia:", err);
    return c.json({ error: message }, 500);
  }
});

const port = Number(process.env.PORT) || 3000;
console.log(`Server is running on port ${port}`);

serve({
  fetch: app.fetch,
  port,
});