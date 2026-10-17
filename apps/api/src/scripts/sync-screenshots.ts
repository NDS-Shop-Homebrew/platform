// Synchronise les captures d'écran depuis le disque vers la base de données.
//
// Utile pour les imports en masse : les images sont déposées dans
// assets/images/screenshots/<slug-du-jeu>/*.png, la base est ensuite mise à
// jour pour refléter ce contenu.

import { PrismaClient } from "@nds-shop-homebrew/prisma";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultOutDir } from "./generate.js";
import { webName } from "../services/catalog.js";

const prisma = new PrismaClient();

export async function syncScreenshotsFromDisk(shotsDir: string): Promise<number> {
  if (!fs.existsSync(shotsDir)) {
    console.warn(`Dossier introuvable, rien à synchroniser : ${shotsDir}`);
    return 0;
  }

  const games = await prisma.game.findMany({ select: { id: true, title: true } });
  const bySlug = new Map(games.map((g) => [webName(g.title), g]));

  let updated = 0;
  for (const dir of fs.readdirSync(shotsDir)) {
    const game = bySlug.get(dir);
    if (!game) continue;

    const dirPath = path.join(shotsDir, dir);
    if (!fs.statSync(dirPath).isDirectory()) continue;

    const files = fs
      .readdirSync(dirPath)
      .filter((f) => f.toLowerCase().endsWith(".png"))
      .sort();

    await prisma.gameScreenshot.deleteMany({ where: { gameId: game.id } });
    for (let i = 0; i < files.length; i++) {
      await prisma.gameScreenshot.create({
        data: { gameId: game.id, url: `/api/v1/assets/screenshots/${dir}/${files[i]}`, order: i },
      });
    }
    updated++;
  }
  return updated;
}

const __filename = fileURLToPath(import.meta.url);

if (import.meta.url === `file://${process.argv[1]}`) {
  const target = process.argv[2] || path.join(defaultOutDir(), "assets", "images", "screenshots");
  syncScreenshotsFromDisk(target)
    .then((count) => {
      console.log(`${count} jeu(x) mis à jour`);
      process.exit(0);
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
