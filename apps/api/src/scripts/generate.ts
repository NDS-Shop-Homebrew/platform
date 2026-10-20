// Générateur de catalogue unifié.
//
// La base de données est la source de vérité. Ce script produit les exports
// dérivés : fiches Markdown, catalogue web, QR codes, atlas d'icônes console
// et catalogue DSi.
//   _ds/<slug>.md   fiches Markdown (frontmatter YAML valide)
//   games.json      catalogue du site web
//   qr/<slug>.png   QR codes de téléchargement
//   atlas/*.t3x     atlas d'icônes 3DS (+ .tdx pour la DSi), servi par l'API
//   db.txt          catalogue DSi
//
// L'application 3DS ne lit plus de catalogue statique : elle interroge
// `/api/v1/catalog` et récupère l'atlas via `/api/v1/assets/atlas/`.
//
// Il remplace les anciens scripts build.ts et generate-full.ts.

import { PrismaClient } from "@nds-shop-homebrew/prisma";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import matter from "gray-matter";
import QRCode from "qrcode";
import { PUBLIC_URL, normalizeUrl, safeArray, toCatalogEntry, webName } from "../services/catalog.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const STORE_FILE = "db-nds-shop";

// Icône transparente 48x48 servant de remplacement lorsqu'un jeu n'a pas
// d'icône : l'atlas doit contenir exactement un cadre par index, sinon les
// index d'icônes des entrées ne correspondent plus aux cadres.
const PLACEHOLDER_ICON = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAAH0lEQVR4nO3BAQEAAACCIP+vbkhAAQAAAAAAAAAALwYkMAAB5ewAXAAAAABJRU5ErkJggg==",
  "base64",
);

let sharedClient: PrismaClient | null = null;

function getClient(client?: PrismaClient): PrismaClient {
  if (client) return client;
  if (!sharedClient) sharedClient = new PrismaClient();
  return sharedClient;
}

/** Répertoire de sortie par défaut : apps/web/public du monorepo. */
export function defaultOutDir(): string {
  return process.env.DOCS_DIR || path.resolve(__dirname, "..", "..", "..", "..", "apps", "web", "public");
}

export interface GenerateOptions {
  outDir?: string;
  client?: PrismaClient;
  priorityOnly?: boolean;
  withQr?: boolean;
  onLog?: (message: string) => void;
}

function storagePath(): string {
  return process.env.STORAGE_PATH || path.resolve(process.cwd(), "..", "..", "storage");
}

function iconBasenameFrom(iconUrl: string | null | undefined, fallback: string): string {
  if (iconUrl) {
    try {
      // Le pathname d'une URL reste percent-encodé (`%26`, `%20`) alors que
      // le nom de fichier sur disque, lui, est décodé.
      const base = path.basename(decodeURIComponent(new URL(iconUrl, PUBLIC_URL).pathname));
      if (base) return base;
    } catch {
      // ignore
    }
  }
  return fallback;
}

function readIcon(iconUrl: string | null | undefined, gameId: string, outDir: string): Buffer | null {
  const base = iconBasenameFrom(iconUrl, `${gameId}.png`);
  const candidates = [
    path.join(storagePath(), "assets", "icons", base),
    path.join(storagePath(), "icons", base),
    path.join(outDir, "assets", "images", "icons", base),
    path.join(outDir, "assets", "icons", base),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      try {
        const buffer = fs.readFileSync(candidate);
        if (buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50) return buffer;
      } catch {
        // ignore
      }
    }
  }
  return null;
}

function findTool(toolName: string): string | null {
  const candidateDirs = [
    path.resolve(process.cwd(), "src", "services", "cia-builder", "bin"),
    path.resolve(__dirname, "..", "services", "cia-builder", "bin"),
    path.resolve(process.cwd(), "tools"),
    path.resolve(process.cwd(), "..", "tools"),
  ];
  for (const dir of candidateDirs) {
    for (const name of [toolName, `${toolName}.exe`]) {
      const full = path.join(dir, name);
      if (fs.existsSync(full)) return full;
    }
  }
  return null;
}

/** Compile les atlas d'icônes si tex3ds / img2tdx.py sont disponibles (best-effort). */
function buildTextureSheets(
  atlasDir: string,
  icons32Dir: string,
  icons48Dir: string,
  log: (message: string) => void,
): void {
  const t3xDest = path.join(atlasDir, `${STORE_FILE}.t3x`);
  const tdxDest = path.join(atlasDir, `${STORE_FILE}.tdx`);

  const tex3ds = findTool("tex3ds");
  const img2tdx = findTool("img2tdx.py");

  if (tex3ds && fs.existsSync(icons48Dir)) {
    try {
      const files = fs
        .readdirSync(icons48Dir)
        .filter((f) => f.endsWith(".png"))
        .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
        .map((f) => `"${path.join(icons48Dir, f)}"`);
      if (files.length > 0) {
        execSync(`"${tex3ds}" --atlas --compress auto -o "${t3xDest}" ${files.join(" ")}`, { stdio: "inherit" });
        log(`Atlas 3DS généré : ${t3xDest}`);
      }
    } catch (error: any) {
      log(`Compilation T3X ignorée : ${error.message}`);
    }
  }

  if (img2tdx && fs.existsSync(icons32Dir)) {
    try {
      const files = fs
        .readdirSync(icons32Dir)
        .filter((f) => f.endsWith(".png"))
        .sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
      if (files.length > 0) {
        const tdsPath = path.join(icons32Dir, "icons.tds");
        fs.writeFileSync(tdsPath, ["-gB8 -gT000000", ...files].join("\n"), "utf8");
        execSync(`python "${img2tdx}" "${tdsPath}" -o "${tdxDest}"`, { cwd: icons32Dir, stdio: "inherit" });
        fs.unlinkSync(tdsPath);
        log(`Atlas DSi généré : ${tdxDest}`);
      }
    } catch (error: any) {
      log(`Compilation TDX ignorée : ${error.message}`);
    }
  }

  if (!fs.existsSync(tdxDest) && fs.existsSync(t3xDest)) {
    fs.copyFileSync(t3xDest, tdxDest);
  }
}

/** Répertoire des ressources statiques du site (icône et logo). */
function webPublicDir(): string {
  return path.resolve(__dirname, "..", "..", "..", "..", "apps", "web", "public");
}

/**
 * Copie les visuels du store à côté de l'atlas : les clients console peuvent
 * afficher l'icône et la couverture depuis les mêmes URL que la feuille.
 */
function copyStoreImages(atlasDir: string, log: (message: string) => void): void {
  const sources: Array<[string, string]> = [
    [path.join(webPublicDir(), "icon-512.png"), "icon.png"],
    [path.join(webPublicDir(), "logo.png"), "cover.png"],
  ];
  for (const [source, name] of sources) {
    if (!fs.existsSync(source)) {
      log(`Visuel du store absent : ${source}`);
      continue;
    }
    fs.copyFileSync(source, path.join(atlasDir, name));
  }
}

export async function generateCatalog(options: GenerateOptions = {}): Promise<void> {
  const client = getClient(options.client);
  const outDir = options.outDir || defaultOutDir();
  const publicUrl = PUBLIC_URL;
  const withQr = options.withQr !== false;
  const log = (message: string) => {
    console.log(message);
    options.onLog?.(message);
  };

  const games = await client.game.findMany({
    include: {
      screenshots: { orderBy: { order: "asc" } },
      downloads: true,
      scripts: true,
    },
    orderBy: { title: "asc" },
  });

  const selected = options.priorityOnly
    ? games.filter(
        (g) => g.priority || (g.updatedAt && Date.now() - g.updatedAt.getTime() < 30 * 24 * 60 * 60 * 1000),
      )
    : games;

  const dsDir = path.join(outDir, "_ds");
  const atlasDir = path.join(outDir, "atlas");
  const icons32Dir = path.join(atlasDir, "32");
  const icons48Dir = path.join(atlasDir, "48");
  const qrDir = path.join(outDir, "qr");
  for (const dir of [dsDir, atlasDir, icons32Dir, icons48Dir, qrDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  // On ne garde que la génération courante : les fiches et QR obsolètes partent.
  for (const file of fs.readdirSync(dsDir)) {
    if (file.endsWith(".md")) fs.unlinkSync(path.join(dsDir, file));
  }
  if (withQr) {
    for (const file of fs.readdirSync(qrDir)) {
      if (file.endsWith(".png")) fs.unlinkSync(path.join(qrDir, file));
    }
  }
  // L'atlas doit contenir exactement un cadre par index courant.
  for (const dir of [icons32Dir, icons48Dir]) {
    for (const file of fs.readdirSync(dir)) {
      if (file.endsWith(".png")) fs.unlinkSync(path.join(dir, file));
    }
  }

  const catalog: Record<string, unknown>[] = [];
  const dbLines: string[] = [];
  let iconIndex = 0;

  for (const game of selected) {
    const entry = toCatalogEntry(game, { publicUrl });

    // Les QR PNG sont écrits ici ; les URL de l'entrée proviennent du service.
    if (withQr) {
      for (const download of game.downloads) {
        if (!/\.(nds|dsi)$/i.test(download.filename)) continue;
        const url = normalizeUrl(download.url);
        if (!url) continue;
        const qrFile = `${webName(download.filename)}.png`;
        await QRCode.toFile(path.join(qrDir, qrFile), url, { width: 225, margin: 4, errorCorrectionLevel: "M" });
      }
    } else {
      entry.qr = {};
    }
    catalog.push(entry);

    fs.writeFileSync(path.join(dsDir, `${webName(game.title)}.md`), matter.stringify("", entry));

    // Atlas d'icônes : on écrit les deux tailles attendues par les clients
    // console. Un cadre par index, toujours (voir PLACEHOLDER_ICON).
    const icon32 = path.join(icons32Dir, `${iconIndex}.png`);
    const icon48 = path.join(icons48Dir, `${iconIndex}.png`);
    const buffer = readIcon(game.iconUrl, game.id, outDir) || PLACEHOLDER_ICON;
    if (!fs.existsSync(icon32)) fs.writeFileSync(icon32, buffer);
    if (!fs.existsSync(icon48)) fs.writeFileSync(icon48, buffer);

    const rom = game.downloads.find((d) => /\.(nds|dsi)$/i.test(d.filename));
    if (rom) {
      const url = normalizeUrl(rom.url) || `${publicUrl}/games/${encodeURIComponent(rom.filename)}`;

      dbLines.push(
        [
          game.title,
          safeArray(game.systems, ["DS"])[0] || "DS",
          game.version || "1.0",
          game.version || "1.0",
          game.developer || game.publisher || "",
          url,
          rom.filename,
          rom.size != null ? rom.size.toString() : "0",
          game.screenshots[0]?.url ? normalizeUrl(game.screenshots[0].url) : "",
        ].join("\t"),
      );
    }

    iconIndex++;
  }

  fs.writeFileSync(path.join(outDir, "games.json"), `${JSON.stringify(catalog, null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, "db.txt"), `1\n\t\n${dbLines.join("\n")}\n`);

  buildTextureSheets(atlasDir, icons32Dir, icons48Dir, log);
  copyStoreImages(atlasDir, log);

  log(`Catalogue généré : ${catalog.length} jeux dans ${outDir}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  generateCatalog({
    outDir: args.find((a) => !a.startsWith("--")) || defaultOutDir(),
    priorityOnly: args.includes("--priority"),
  })
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
