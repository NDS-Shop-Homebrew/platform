import { PrismaClient } from "@nds-shop-homebrew/prisma";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { execSync } from "child_process";
import { UniStore, StoreEntry } from "./unistore.js";

const prisma = new PrismaClient();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_URL = process.env.SITE_URL || "https://db-nds-shop.fr";

function webName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function safeJsonParse<T>(val: string | null | undefined, fallback: T): T {
  if (!val) return fallback;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

function isPng(buf: Buffer): boolean {
  return buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}

function corruptPng(buf: Buffer): boolean {
  return !isPng(buf) || buf.length < 1000 || buf.length > 50_000;
}

async function downloadImage(gameId: string): Promise<Buffer | null> {
  const STORAGE_PATH = process.env.STORAGE_PATH || path.resolve(process.cwd(), "..", "..", "storage");
  const localCandidates = [
    path.join(STORAGE_PATH, "assets", "icons", `${gameId}.png`),
    path.resolve(__dirname, "..", "..", "..", "db-nds-shop", "frontend", "public", "assets", "images", "icons", `${gameId}.png`),
    path.resolve(__dirname, "..", "..", "..", "db-nds-shop", "frontend", "public", "assets", "icons", `${gameId}.png`),
  ];

  for (const candidate of localCandidates) {
    if (fs.existsSync(candidate)) {
      try {
        const buf = fs.readFileSync(candidate);
        if (!corruptPng(buf)) return buf;
      } catch {}
    }
  }

  return null;
}

// ponytail: sources locales uniquement; serveur local = source de non-déterminisme
function resolveLocalRom(filename: string): string | null {
  const STORAGE_PATH = process.env.STORAGE_PATH || path.resolve(process.cwd(), "..", "..", "storage");
  const romCandidates = [
    ...(process.env.ROMS_PATH ? [path.join(process.env.ROMS_PATH, filename)] : []),
    path.join(STORAGE_PATH, "assets", "roms", "nds", filename),
    path.join(STORAGE_PATH, "assets", "roms", filename),
    path.join(STORAGE_PATH, "roms", "nds", filename),
    path.join(STORAGE_PATH, "roms", filename),
  ];
  return romCandidates.find((p) => fs.existsSync(p) && fs.statSync(p).size > 0) || null;
}

function normalizeUrl(url: string | null): string {
  if (!url) return "";
  const host = process.env.SITE_URL ? new URL(process.env.SITE_URL).hostname : "";
  const publicBase = PUBLIC_URL.replace(/\/+$/, "");
  try {
    const u = new URL(url);
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1" || (host && u.hostname === host)) {
      return `${publicBase}${u.pathname}${u.search}`;
    }
  } catch {}
  return url;
}

function findTool(toolName: string): string | null {
  const candidateDirs = [
    path.resolve(__dirname, "..", "..", "..", "db-nds-shop", "source"),
    path.resolve(__dirname, "..", "services", "cia-builder", "bin"),
    path.resolve(process.cwd(), "source"),
    path.resolve(process.cwd(), "..", "db-nds-shop", "source"),
  ];

  for (const dir of candidateDirs) {
    const full = path.join(dir, toolName);
    if (fs.existsSync(full)) return full;
    const fullExe = path.join(dir, `${toolName}.exe`);
    if (fs.existsSync(fullExe)) return fullExe;
  }
  return null;
}

function buildTextureSheets(unistoreDir: string, icons32Dir: string, icons48Dir: string) {
  const t3xDest = path.join(unistoreDir, "db-nds-shop.t3x");
  const tdxDest = path.join(unistoreDir, "db-nds-shop.tdx");

  const tex3dsBin = findTool("tex3ds");
  const gritBin = findTool("grit");
  const img2tdxPy = findTool("img2tdx.py");

  const toolsDir = gritBin ? path.dirname(gritBin) : "";
  const env = {
    ...process.env,
    PATH: toolsDir ? `${toolsDir}${path.delimiter}${process.env.PATH}` : process.env.PATH,
  };

  if (tex3dsBin && fs.existsSync(icons48Dir)) {
    try {
      const files = fs
        .readdirSync(icons48Dir)
        .filter((f) => f.endsWith(".png"))
        .sort((a, b) => parseInt(a) - parseInt(b))
        .map((f) => `"${path.join(icons48Dir, f)}"`);

      if (files.length > 0) {
        console.log(`🎨 Compilation T3X via tex3ds (${files.length} icônes 48px)...`);
        execSync(`"${tex3dsBin}" --atlas --compress auto -o "${t3xDest}" ${files.join(" ")}`, {
          stdio: "inherit",
          env,
        });
        console.log(`✓ Atlas 3DS généré : ${t3xDest}`);
      }
    } catch (err: any) {
      console.warn(`⚠ Erreur compilation T3X : ${err.message}`);
    }
  } else {
    console.warn(`⚠ tex3ds introuvable, génération .t3x ignorée.`);
  }

  if (img2tdxPy && fs.existsSync(icons32Dir)) {
    try {
      const files = fs
        .readdirSync(icons32Dir)
        .filter((f) => f.endsWith(".png"))
        .sort((a, b) => parseInt(a) - parseInt(b));

      if (files.length > 0) {
        console.log(`🎨 Compilation TDX via img2tdx.py (${files.length} icônes 32px)...`);

        const tdsContent = ["-gB8 -gT000000", ...files].join("\n");
        const tdsPath = path.join(icons32Dir, "icons.tds");
        fs.writeFileSync(tdsPath, tdsContent, "utf8");

        execSync(`python "${img2tdxPy}" "${tdsPath}" -o "${tdxDest}"`, {
          cwd: icons32Dir,
          stdio: "inherit",
          env,
        });

        if (fs.existsSync(tdsPath)) fs.unlinkSync(tdsPath);
        console.log(`✓ Atlas DSi généré : ${tdxDest}`);
      }
    } catch (err: any) {
      console.warn(`⚠ Erreur compilation TDX : ${err.message}`);
      if (fs.existsSync(t3xDest) && !fs.existsSync(tdxDest)) {
        fs.copyFileSync(t3xDest, tdxDest);
      }
    }
  } else if (fs.existsSync(t3xDest) && !fs.existsSync(tdxDest)) {
    fs.copyFileSync(t3xDest, tdxDest);
    console.log(`✓ Atlas DSi copié depuis T3X : ${tdxDest}`);
  }
}

async function generateFullBuild(docsDir: string, priorityOnly = false) {
  console.log("=== Démarrage du Build Global UniStore & Web ===");

  const games = await prisma.game.findMany({
    include: { screenshots: { orderBy: { order: "asc" } }, downloads: true, scripts: true },
    orderBy: { title: "asc" },
  });

  console.log(`📊 ${games.length} jeux trouvés en base.`);

  const gamesToProcess = priorityOnly
    ? games.filter((g) => g.priority || (g.updatedAt && Date.now() - g.updatedAt.getTime() < 30 * 24 * 60 * 60 * 1000))
    : games;

  const dsDir = path.join(docsDir, "_ds");
  const unistoreDir = path.join(docsDir, "unistore");
  const icons32Dir = path.join(unistoreDir, "32");
  const icons48Dir = path.join(unistoreDir, "48");

  [dsDir, unistoreDir, icons32Dir, icons48Dir].forEach((d) => {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  });

  const store = new UniStore({
    title: "NDS-Shop",
    author: "NDS-Shop-Homebrew",
    description: "Boutique et catalogue de jeux Nintendo DS pour 3DS & DSi",
    url: `${PUBLIC_URL}/unistore/db-nds-shop.unistore`,
    sheetURL: `${PUBLIC_URL}/unistore/db-nds-shop.t3x`,
    sheetURLDsi: `${PUBLIC_URL}/unistore/db-nds-shop.tdx`,
    iconURL: `${PUBLIC_URL}/unistore/icon.png`,
    coverURL: `${PUBLIC_URL}/unistore/cover.png`,
  });

  let iconIndex = 0;

  for (const game of gamesToProcess) {
    const icon32Path = path.join(icons32Dir, `${iconIndex}.png`);
    const icon48Path = path.join(icons48Dir, `${iconIndex}.png`);

    if (!fs.existsSync(icon32Path) || !fs.existsSync(icon48Path) || corruptPng(fs.readFileSync(icon32Path))) {
      const iconBuffer = await downloadImage(game.id);
      if (iconBuffer) {
        fs.writeFileSync(icon32Path, iconBuffer);
        fs.writeFileSync(icon48Path, iconBuffer);
      }
    }

    const ndsDownload = game.downloads.find((d) => /\.nds$/i.test(d.filename));
    if (ndsDownload) {
      const romPath = resolveLocalRom(ndsDownload.filename);
      const romSize = romPath ? fs.statSync(romPath).size : Number(ndsDownload.size || 0);
      const downloadUrl = romPath
        ? `${PUBLIC_URL}/api/v1/download/${encodeURIComponent(ndsDownload.filename)}`
        : normalizeUrl(ndsDownload.url) || `${PUBLIC_URL}/assets/roms/nds/${encodeURIComponent(ndsDownload.filename)}`;

      const entry: StoreEntry = {
        title: game.title,
        titleId: game.titleId || "",
        version: game.version || "1.0.0",
        publisher: game.publisher || "",
        developer: game.developer || "",
        iconIndex,
        rom: ndsDownload.filename,
        size: romSize,
        url: downloadUrl,
        description: game.descriptionMd || game.scripts.map((s) => s.output).filter(Boolean).join("\n"),
        screenshots: game.screenshots.map((s) => ({ url: normalizeUrl(s.url), description: s.order === 0 ? "Boxart" : "Capture" })),
      };
      store.append(entry);
    }

    iconIndex++;
  }

  const unistorePath = path.join(unistoreDir, "db-nds-shop.unistore");
  const unistoreJsonPath = path.join(unistoreDir, "db-nds-shop.json");
  store.save(unistorePath, unistoreJsonPath);
  console.log(`✓ Fichier .unistore généré (1 ligne) : ${unistorePath}`);
  console.log(`✓ Fichier .json généré (indenté) : ${unistoreJsonPath}`);

  buildTextureSheets(unistoreDir, icons32Dir, icons48Dir);

  const gamesJson = gamesToProcess.map((g) => ({
    title: g.title,
    author: g.author || "",
    developer: g.developer || "",
    publisher: g.publisher || "",
    version: g.version || "",
    titleId: g.titleId || "",
    systems: safeJsonParse<string[]>(g.systems, ["DS"]),
    genres: safeJsonParse<string[]>(g.genres, []),
    categories: safeJsonParse<string[]>(g.categories, []),
    color: g.color || "",
    color_bg: g.colorBg || "",
    priority: g.priority,
    stars: g.stars,
    icon: normalizeUrl(g.iconUrl) || "",
    image: normalizeUrl(g.imageUrl) || "",
    boxart: normalizeUrl(g.boxartUrl) || "",
    downloads: Object.fromEntries(
      g.downloads.map((d) => [d.filename, { url: normalizeUrl(d.url), size: d.size != null ? Number(d.size) : null }])
    ),
    screenshots: g.screenshots.map((s) => ({ url: normalizeUrl(s.url), order: s.order })),
  }));

  fs.writeFileSync(path.join(docsDir, "games.json"), JSON.stringify(gamesJson, null, 2));
  console.log("✓ games.json généré");

  const dbLines = gamesToProcess
    .flatMap((game) =>
      game.downloads
        .filter((d) => d.filename.toLowerCase().endsWith(".nds"))
        .map((dl) =>
          [
            game.title,
            safeJsonParse<string[]>(game.systems, ["DS"])[0] || "DS",
            game.version || "1.0",
            game.version || "1.0",
            game.developer || game.publisher || "",
            dl.url ? normalizeUrl(dl.url) : "",
            dl.filename || "",
            dl.size != null ? dl.size.toString() : "0",
            game.screenshots[0]?.url ? normalizeUrl(game.screenshots[0].url) : "",
          ].join("\t")
        )
    )
    .join("\n");

  fs.writeFileSync(path.join(docsDir, "db.txt"), `1\n\t\n${dbLines}\n`);
  console.log("✓ DSi db.txt généré");

  await prisma.$disconnect();
  console.log("=== Build UniStore & Web terminé avec succès ===");
}

export { generateFullBuild };

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const defaultDocsDir = process.env.DOCS_DIR || path.resolve(__dirname, "..", "..", "..", "db-nds-shop", "frontend", "public");
  const docsDir = args[0] || defaultDocsDir;
  const priorityOnly = args.includes("--priority");

  generateFullBuild(docsDir, priorityOnly).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}