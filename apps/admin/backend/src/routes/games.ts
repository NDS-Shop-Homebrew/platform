import express from "express";
import fs from "fs";
import path from "path";
import { requireAdmin } from "../middleware/auth.ts";
import prisma from "../lib/prisma.ts";
import { upsertNdsdbEntry } from "../lib/ndsdb.ts";
import { webFileName, webName } from "../lib/slug.ts";

const router = express.Router();

const SITE_URL = (process.env.SITE_URL || "https://db-nds-shop.fr").replace(/\/+$/, "");
const API_BASE = (process.env.NDSDB_BASE || "http://localhost:3000").replace(/\/+$/, "");

// Même normalisation que le frontend (RequestGame.tsx) pour matcher les demandes
const normTitle = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[()[\],.'"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const baseTitle = (s: string) => {
  // ponytail: strip répété jusqu'à stabilité — sinon "Emeraude (Europe)" → "…emeraude"
  // mais "Emeraude" seul → "…emerau" (le "de" d'Allemagne est striper d'un seul côté)
  let out = normTitle(s);
  let prev: string;
  do {
    prev = out;
    out = out
      .replace(/\s*(france|europe|usa|japan|asia|australia|en|fr|de|es|it|jp)\s*$/i, "")
      .trim();
  } while (out !== prev);
  return out;
};

// Purge les demandes de jeux satisfaites par l'ajout d'un jeu au catalogue
// ponytail: non bloquant — si la BDD est down, la création du jeu réussit quand même
async function purgeRequests(title: string) {
  try {
    const requests = await prisma.gameRequest.findMany();
    const t = normTitle(title);
    const b = baseTitle(title);
    const ids = requests
      .filter((r) => normTitle(r.title) === t || (b.length >= 3 && baseTitle(r.title) === b))
      .map((r) => r.id);
    if (ids.length > 0) {
      await prisma.gameRequest.deleteMany({ where: { id: { in: ids } } });
      console.log(`🧹 ${ids.length} demande(s) purgée(s) après ajout de "${title}"`);
    }
  } catch (err) {
    console.error("⚠️ Purge des demandes échouée:", err);
  }
}

// Scripts d'installation pour la console (télécharge ROM + forwarder, installe).
const generateScripts = (downloads: any, screenshots: any[] = []) => {
  const scripts: Record<string, any[]> = {};
  Object.keys(downloads || {})
    .filter((name) => name.endsWith(".nds"))
    .forEach((ndsName) => {
      const boxart =
        screenshots.find((s) => s.url.includes("/boxart/")) || screenshots[screenshots.length - 1];
      const ciaName = ndsName.replace(/\.nds$/i, ".cia");
      scripts[ndsName] = [
        {
          type: "downloadFile",
          file: boxart ? boxart.url : `${SITE_URL}/api/v1/assets/boxart/${encodeURIComponent(ndsName)}.png`,
          output: `/_nds/TwiLightMenu/boxart/${ndsName}.png`,
        },
        {
          type: "downloadFile",
          file: `${SITE_URL}/api/v1/download/${encodeURIComponent(ndsName)}`,
          output: `/roms/nds/${ndsName}`,
        },
        {
          type: "downloadFile",
          file: `${SITE_URL}/api/v1/download/${encodeURIComponent(ciaName)}`,
          output: `/${ciaName}`,
        },
        { type: "installCia", file: `/${ciaName}` },
        { type: "deleteFile", file: `/${ciaName}` },
      ];
    });
  return scripts;
};

const safeArray = (value?: string | null): string[] => {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

/** Taille locale d'un fichier (ROM ou forwarder), si présente sur le disque. */
function localSize(filename: string): number | null {
  const dirs = [
    process.env.ROMS_PATH,
    process.env.FORWARDER_PATH,
    process.env.STORAGE_PATH ? path.join(process.env.STORAGE_PATH, "roms") : null,
  ].filter(Boolean) as string[];
  for (const dir of dirs) {
    const candidate = path.join(dir, filename);
    try {
      if (fs.existsSync(candidate)) return fs.statSync(candidate).size;
    } catch {
      // ignore
    }
  }
  return null;
}

const INCLUDE = {
  downloads: true,
  screenshots: { orderBy: { order: "asc" as const } },
  scripts: true,
};

/** Sérialise un jeu de la base vers le format attendu par l'admin. */
function serialize(game: any) {
  return {
    title: game.title,
    titleId: game.titleId || "",
    author: game.author || "",
    developer: game.developer || "",
    publisher: game.publisher || "",
    version: game.version || "",
    description: game.descriptionMd || "",
    genres: safeArray(game.genres),
    categories: safeArray(game.categories),
    systems: safeArray(game.systems),
    downloads: Object.fromEntries(game.downloads.map((d: any) => [d.filename, { url: d.url }])),
    screenshots: game.screenshots.map((s: any, index: number) => ({
      url: s.url,
      description: index === 0 ? "Boxart" : "Screenshot",
    })),
    icon: game.iconUrl || "",
    updated: game.updatedAt.toISOString(),
    fileName: webFileName(game.title),
  };
}

// La boxart vit dans les captures : la route d'upload "screenshot" renvoie déjà une
// URL /api/v1/assets/boxart/…, que le formulaire range dans `screenshots`.
// Même règle que generateScripts(), pour que le catalogue, la fiche et les scripts
// de la console désignent la même image.
const boxartOf = (screenshots: any[] = []) =>
  screenshots.find((s) => s?.url?.includes("/boxart/")) || screenshots[screenshots.length - 1];

function scalarData(body: any) {
  return {
    title: String(body.title || "").trim(),
    author: body.author || null,
    developer: body.developer || null,
    publisher: body.publisher || null,
    version: body.version || null,
    descriptionMd: body.description || null,
    systems: JSON.stringify(body.systems?.length ? body.systems : ["DS"]),
    genres: JSON.stringify(body.genres || []),
    categories: JSON.stringify(body.categories?.length ? body.categories : ["game"]),
    iconUrl: body.icon || null,
    imageUrl: body.image || body.icon || null,
    boxartUrl: boxartOf(body.screenshots)?.url || null,
  };
}

const downloadsCreate = (downloads: any) =>
  Object.entries(downloads || {}).map(([filename, value]: [string, any]) => ({
    filename,
    url: value.url,
    size: localSize(filename),
    type: (filename.split(".").pop() || "").toLowerCase() || null,
  }));

const screenshotsCreate = (screenshots: any[]) =>
  (screenshots || []).map((s, order) => ({ url: s.url, order }));

const scriptsCreate = (scripts: Record<string, any[]>) =>
  Object.entries(scripts).flatMap(([name, list]) =>
    list.map((s) => ({ name, type: s.type, file: s.file, output: s.output ?? null })),
  );

/** Déclenche la génération des exports côté API (non bloquant). */
function triggerGeneration() {
  fetch(`${API_BASE}/api/build/unistore`, { method: "POST" })
    .then(async (response) => {
      if (!response.ok) console.error("Génération: HTTP", response.status, await response.text());
      else console.log("Génération des exports déclenchée");
    })
    .catch((err) => console.error("Génération injoignable:", err.message));
}

// GET /api/games — liste des jeux
router.get("/", async (_req, res) => {
  try {
    const games = await prisma.game.findMany({ include: INCLUDE, orderBy: { title: "asc" } });
    res.json(games.map(serialize));
  } catch (err) {
    console.error("Lecture des jeux:", err);
    res.status(500).json({ error: "Erreur lors de la lecture des jeux" });
  }
});

// POST /api/games — création
router.post("/", requireAdmin, async (req, res) => {
  const { title, titleId, downloads, screenshots } = req.body || {};
  if (!title) return res.status(400).json({ error: "Titre requis" });

  const normalizedTitleId = titleId ? String(titleId).toUpperCase() : null;
  if (normalizedTitleId) {
    const existing = await prisma.game.findUnique({ where: { titleId: normalizedTitleId } });
    if (existing) {
      return res.status(409).json({
        error: "Ce jeu existe déjà",
        fileName: webFileName(existing.title),
      });
    }
  }

  const scripts = generateScripts(downloads || {}, screenshots || []);
  try {
    const game = await prisma.game.create({
      data: {
        ...scalarData({ ...req.body, title }),
        titleId: normalizedTitleId,
        downloads: { create: downloadsCreate(downloads) },
        screenshots: { create: screenshotsCreate(screenshots) },
        scripts: { create: scriptsCreate(scripts) },
      },
    });

    await upsertNdsdbEntry({ ...req.body, title });
    await purgeRequests(title);
    triggerGeneration();

    res.json({ message: "Jeu créé !", fileName: webFileName(game.title) });
  } catch (err) {
    console.error("Création du jeu:", err);
    res.status(500).json({ error: "Échec de la création du jeu" });
  }
});

// PUT /api/games/:filename — mise à jour (identifié par slug ou id)
router.put("/:filename", requireAdmin, async (req, res) => {
  const slug = decodeURIComponent(String(req.params.filename)).replace(/\.json$/, "");
  const games = await prisma.game.findMany({ include: INCLUDE });
  const game = games.find((g) => g.id === slug || webName(g.title) === slug);
  if (!game) return res.status(404).json({ error: "Jeu non trouvé" });

  const scripts = generateScripts(req.body?.downloads || {}, req.body?.screenshots || []);
  try {
    await prisma.game.update({
      where: { id: game.id },
      data: {
        ...scalarData(req.body || {}),
        titleId: req.body?.titleId ? String(req.body.titleId).toUpperCase() : game.titleId,
        downloads: { deleteMany: {}, create: downloadsCreate(req.body?.downloads) },
        screenshots: { deleteMany: {}, create: screenshotsCreate(req.body?.screenshots) },
        scripts: { deleteMany: {}, create: scriptsCreate(scripts) },
      },
    });

    await upsertNdsdbEntry({ ...req.body, title: req.body?.title || game.title });
    triggerGeneration();

    res.json({ message: "Jeu mis à jour !" });
  } catch (err: any) {
    console.error("Mise à jour du jeu:", err);
    if (err?.code === "P2002") return res.status(409).json({ error: "Ce titleId est déjà utilisé" });
    res.status(500).json({ error: "Échec de la mise à jour du jeu" });
  }
});

export default router;
