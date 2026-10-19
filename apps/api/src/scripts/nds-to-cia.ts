import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@nds-shop-homebrew/prisma";
import { convertRomToCia } from "../services/forwarder.service.js";
import { buildManifest } from "../lib/forwarder/manifest.js";

const prisma = new PrismaClient();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_URL = process.env.SITE_URL || "https://db-nds-shop.fr";


interface CliArgs {
  roms?: string;
  out?: string;
  card?: string;
  gamepath?: string;
  tid?: string;
  fromApps?: string;
  fromDb?: boolean;
  verbose?: boolean;
  help?: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: Record<string, any> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const val = argv[i + 1];
      if (val === undefined || val.startsWith("--")) {
        args[key] = true;
      } else {
        args[key] = val;
        i++;
      }
    }
  }
  return {
    roms: args.roms,
    out: args.out,
    card: args.card || "sdcard",
    gamepath: args.gamepath || "/roms/nds",
    tid: args.tid,
    fromApps: args["from-apps"],
    fromDb: Boolean(args["from-db"]),
    verbose: Boolean(args.verbose),
    help: Boolean(args.help || args.h),
  };
}

interface WorkEntry {
  romPath: string;
  romName: string;
  base: string;
  gamepath: string;
  out: string;
  gameId?: string;
}

async function buildEntries(args: CliArgs): Promise<WorkEntry[]> {
  const romsDir = args.roms;
  if (!romsDir || !existsSync(romsDir)) {
    throw new Error("--roms <dir> requis (dossier des ROMs .nds)");
  }

  const gamePathPrefix = args.gamepath || "/roms/nds";
  const entries: WorkEntry[] = [];

  const pushEntry = (
    fileName: string,
    forcedGamePath?: string,
    gameId?: string,
  ) => {
    const romPath = path.join(romsDir, fileName);
    if (!existsSync(romPath)) {
      console.warn(`⚠ ROM manquante sur le disque : ${fileName} (ignorée)`);
      return;
    }
    const base = fileName.replace(/\.(nds|dsi)$/i, "");
    entries.push({
      romPath,
      romName: fileName,
      base,
      gamepath:
        forcedGamePath || `${gamePathPrefix.replace(/\/+$/, "")}/${fileName}`,
      out: `${base}.cia`,
      gameId,
    });
  };

  if (args.fromDb) {
    const games = await prisma.game.findMany({
      include: { downloads: true },
    });

    for (const g of games) {
      const dl = g.downloads.find((d) => /\.(nds|dsi)$/i.test(d.filename));
      if (dl) pushEntry(dl.filename, undefined, g.id);
    }
    return entries;
  }

  if (args.fromApps) {
    const manifest = buildManifest(args.fromApps, gamePathPrefix);
    for (const entry of manifest) {
      pushEntry(entry.rom, entry.gamepath);
    }
    return entries;
  }

  for (const fileName of readdirSync(romsDir).sort()) {
    if (/\.(nds|dsi)$/i.test(fileName)) {
      pushEntry(fileName);
    }
  }

  return entries;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    console.log(`
Usage:
  npx tsx src/scripts/nds-to-cia.ts --roms <dir> --out <dir> [options]

Options:
  --roms <dir>          Dossier des ROMs .nds (requis)
  --out <dir>           Dossier de destination des .cia (requis)
  --from-db             Lit les jeux depuis la base de données Prisma
  --from-apps <dir>     Restreint aux fichiers JSON de source/apps
  --card <id>           Modèle de carte forwarder (défaut: sdcard)
  --gamepath <prefix>   Chemin SD cible (défaut: /roms/nds)
  --tid <AAAA>          Force un TID fixe (défaut: aléatoire)
  --verbose             Affiche les logs de make_cia
    `);
    return;
  }

  if (!args.out) throw new Error("--out <dir> requis");

  const entries = await buildEntries(args);
  if (entries.length === 0) {
    console.log("Aucune ROM à convertir.");
    await prisma.$disconnect();
    return;
  }

  mkdirSync(args.out, { recursive: true });

  console.log(`Modèle carte : ${args.card}`);
  console.log(`ROMs         : ${entries.length} à convertir → ${args.out}\n`);

  let ok = 0;
  let failed = 0;

  for (const entry of entries) {
    const outCiaPath = path.join(args.out, entry.out);

    if (existsSync(outCiaPath)) {
      console.log(`=  ${entry.romName} → ${entry.out} (déjà existant, skip)`);
      ok++;
      continue;
    }

    process.stdout.write(`🔄  ${entry.romName} → ${entry.out} ... `);

    try {
      const romBuffer = readFileSync(entry.romPath);

      const { tid, size } = await convertRomToCia(romBuffer, entry.romName, {
        cardId: args.card,
        gamePathPrefix: args.gamepath,
        outputDir: args.out,
        forcedTid: args.tid,
        verbose: args.verbose,
      });

      if (entry.gameId) {
        // Servi par la route de téléchargement (FORWARDER_PATH) : l'API n'expose
        // pas de dossier `assets/roms/cia`.
        const publicUrl = `${PUBLIC_URL}/api/v1/download/${encodeURIComponent(entry.out)}`;
        const existingDl = await prisma.gameDownload.findFirst({
          where: { gameId: entry.gameId, filename: entry.out },
        });

        if (existingDl) {
          await prisma.gameDownload.update({
            where: { id: existingDl.id },
            data: { size: BigInt(size), url: publicUrl },
          });
        } else {
          await prisma.gameDownload.create({
            data: {
              id: (await import("node:crypto")).randomUUID(),
              gameId: entry.gameId,
              filename: entry.out,
              url: publicUrl,
              size: BigInt(size),
              type: "cia",
            },
          });
        }
      }

      process.stdout.write(`✅ (TID ${tid})\n`);
      ok++;
    } catch (err: any) {
      process.stdout.write(`❌ ${err.message}\n`);
      failed++;
    }
  }

  await prisma.$disconnect();
  console.log(`\nTerminé : ${ok} générés, ${failed} échecs.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
