import { PrismaClient } from "@nds-shop-homebrew/prisma";
import { randomUUID } from "node:crypto";

const prisma = new PrismaClient();

export async function findGame(identifier: string) {
  return prisma.game.findFirst({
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
}

export async function updateGameIcon(gameIdOrTitle: string, iconUrl: string) {
  const game = await findGame(gameIdOrTitle);
  if (!game) throw new Error(`Jeu non trouvé : ${gameIdOrTitle}`);

  return prisma.game.update({
    where: { id: game.id },
    data: { iconUrl },
  });
}

export async function updateGameBoxart(gameIdOrTitle: string, boxartUrl: string) {
  const game = await findGame(gameIdOrTitle);
  if (!game) throw new Error(`Jeu non trouvé : ${gameIdOrTitle}`);

  return prisma.game.update({
    where: { id: game.id },
    data: { boxartUrl },
  });
}

export async function addGameScreenshot(
  gameIdOrTitle: string,
  url: string,
  order = 0
) {
  const game = await findGame(gameIdOrTitle);
  if (!game) throw new Error(`Jeu non trouvé : ${gameIdOrTitle}`);

  return prisma.gameScreenshot.create({
    data: {
      id: randomUUID(),
      gameId: game.id,
      url,
      order,
    },
  });
}

export async function updateGameScreenshots(
  gameIdOrTitle: string,
  screenshots: Array<{ url: string }>
) {
  const game = await findGame(gameIdOrTitle);
  if (!game) throw new Error(`Jeu non trouvé : ${gameIdOrTitle}`);

  await prisma.gameScreenshot.deleteMany({
    where: { gameId: game.id },
  });

  if (screenshots.length === 0) return;

  return prisma.gameScreenshot.createMany({
    data: screenshots.map((s, idx) => ({
      id: randomUUID(),
      gameId: game.id,
      url: s.url,
      order: idx,
    })),
  });
}

export async function closeDb() {
  await prisma.$disconnect();
}