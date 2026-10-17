import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@nds-shop-homebrew/prisma";
import { parseCard, type ForwarderCard } from "../lib/forwarder/cards.js";
import { buildPatchedNDS } from "../lib/forwarder/ndsPatcher.js";
import { extractIconPng } from "../lib/forwarder/extractIcon.js";
import { getRandomTid } from "../lib/forwarder/tidList.js";

const prisma = new PrismaClient();

const BIN_DIR = path.resolve(process.cwd(), "src", "services", "cia-builder", "bin");
const TEMPLATES_DIR = path.resolve(process.cwd(), "src", "services", "cia-builder", "templates");

const MAKE_CIA = process.platform === "win32"
  ? path.join(BIN_DIR, "make_cia.exe")
  : process.platform === "darwin"
    ? path.join(BIN_DIR, "make_cia_macos")
    : path.join(BIN_DIR, "make_cia_linux");

export function loadCardTemplate(cardId = "sdcard"): { card: ForwarderCard; template: Buffer } {
  const fwdPath = path.join(TEMPLATES_DIR, `${cardId}.fwd`);
  const ndsPath = path.join(TEMPLATES_DIR, `${cardId}.nds`);

  if (!existsSync(fwdPath) || !existsSync(ndsPath)) {
    throw new Error(`Template carte "${cardId}" introuvable dans ${TEMPLATES_DIR}`);
  }

  return {
    card: parseCard(readFileSync(fwdPath, "utf8")),
    template: readFileSync(ndsPath),
  };
}

export interface ConvertOptions {
  cardId?: string;
  gamePathPrefix?: string;
  outputDir: string;
  forcedTid?: string;
  verbose?: boolean;
}

export async function convertRomToCia(
  romBuffer: Buffer,
  romFileName: string,
  options: ConvertOptions
): Promise<{ outPath: string; tid: string; size: number }> {
  if (!existsSync(MAKE_CIA)) {
    throw new Error(`make_cia introuvable à l'emplacement : ${MAKE_CIA}`);
  }

  const { card, template } = loadCardTemplate(options.cardId || "sdcard");
  const tid = options.forcedTid || getRandomTid();
  const gamepath = `${(options.gamePathPrefix || "/roms/nds").replace(/\/+$/, "")}/${romFileName}`;

  const { template: patchedTemplate } = buildPatchedNDS(romBuffer, template, card, {
    tid,
    gamepath,
  });

  mkdirSync(options.outputDir, { recursive: true });
  const tempDir = path.join(tmpdir(), `nds-cia-${randomUUID()}`);
  mkdirSync(tempDir, { recursive: true });

  try {
    const patchedName = "in.nds";
    const patchedPath = path.join(tempDir, patchedName);
    writeFileSync(patchedPath, patchedTemplate);

    const result = spawnSync(MAKE_CIA, [`--srl=${patchedName}`], {
      cwd: tempDir,
      timeout: 120000,
      encoding: "utf8",
      stdio: options.verbose ? "inherit" : "pipe",
    });

    if (result.error || result.status !== 0) {
      const errMsg = result.error ? result.error.message : result.stderr?.trim() || `Exit ${result.status}`;
      throw new Error(`make_cia a échoué pour "${romFileName}" : ${errMsg}`);
    }

    let ciaPath = path.join(tempDir, "in.cia");
    if (!existsSync(ciaPath)) {
      const found = readdirSync(tempDir).filter((f) => f.endsWith(".cia"));
      if (found.length !== 1) throw new Error(`Sortie .cia introuvable pour "${romFileName}"`);
      ciaPath = path.join(tempDir, found[0]);
    }

    const baseName = romFileName.replace(/\.(nds|dsi)$/i, "");
    const outPath = path.join(options.outputDir, `${baseName}.cia`);
    copyFileSync(ciaPath, outPath);

    const stats = statSync(outPath);
    return { outPath, tid, size: stats.size };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

export async function processGameIcon(
  gameId: string,
  romBuffer: Buffer,
  iconsDir: string,
  publicBaseUrl: string
): Promise<string> {
  const iconBuffer = extractIconPng(romBuffer);
  const iconFileName = `${gameId}.png`;
  const iconPath = path.join(iconsDir, iconFileName);

  mkdirSync(iconsDir, { recursive: true });
  writeFileSync(iconPath, iconBuffer);

  const iconUrl = `${publicBaseUrl.replace(/\/+$/, "")}/api/v1/assets/icons/${iconFileName}`;

  await prisma.game.update({
    where: { id: gameId },
    data: { iconUrl },
  });

  return iconUrl;
}