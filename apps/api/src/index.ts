import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import path from "node:path";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@nds-shop-homebrew/prisma";
import { convertRomToCia } from "./services/forwarder.service.js";

const app = new Hono();
const prisma = new PrismaClient();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PUBLIC_URL = process.env.SITE_URL || "https://db-nds-shop.fr";

app.use("/*", cors());

app.get("/", (c) => c.text("NDS-Shop API is running"));

// ─────────────────────────────────────────────────────────────────────────────
// Build UniStore & Store Datasets
// ─────────────────────────────────────────────────────────────────────────────

let isBuildingUnistore = false;

app.post("/api/build/unistore", async (c) => {
  if (isBuildingUnistore) {
    return c.json({ error: "Un build UniStore est déjà en cours d'exécution." }, 409);
  }

  isBuildingUnistore = true;
  console.log("\n🚀 [API] Déclenchement de la génération UniStore & Datasets...");

  const scriptPath = path.resolve(__dirname, "scripts", "generate-full.ts");
  const isWindows = process.platform === "win32";
  const npxCmd = isWindows ? "npx.cmd" : "npx";

  const buildProcess = spawn(npxCmd, ["tsx", scriptPath], {
    cwd: path.resolve(__dirname, ".."),
    stdio: "inherit",
    shell: true,
  });

  buildProcess.on("close", (code) => {
    isBuildingUnistore = false;
    if (code === 0) {
      console.log("✨ [API] UniStore, db.txt et JSON générés avec succès.");
    } else {
      console.error(`❌ [API] Échec de la génération UniStore (code ${code}).`);
    }
  });

  buildProcess.on("error", (err) => {
    isBuildingUnistore = false;
    console.error("❌ [API] Erreur process UniStore:", err);
  });

  return c.json({
    success: true,
    message: "Génération UniStore lancée en tâche de fond sur l'API.",
  });
});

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
    const publicUrl = `${PUBLIC_URL}/assets/roms/cia/${encodeURIComponent(ciaFileName)}`;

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