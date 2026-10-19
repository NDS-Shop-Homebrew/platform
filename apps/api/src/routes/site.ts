// Flux RSS et sitemap du site, générés depuis la base.
//
// Portage de l'ancien backend Express : ces deux ressources étaient servies à
// la racine du domaine (voir le lien `/rss.xml` du pied de page), pas sous
// `/api`. Elles restent donc montées à la racine par `index.ts` et détournées
// vers l'API par le reverse proxy (voir README, « Reverse proxy »).

import { Hono } from "hono";
import type { PrismaClient } from "@nds-shop-homebrew/prisma";
import { PUBLIC_URL, webName } from "../services/catalog.js";

const SITE_URL = PUBLIC_URL;

const STATIC_PAGES = [
  { path: "", priority: "1.0" },
  { path: "/game-list", priority: "0.8" },
  { path: "/about", priority: "0.8" },
  { path: "/request", priority: "0.8" },
  { path: "/docs", priority: "0.8" },
  { path: "/favorites", priority: "0.8" },
  { path: "/tutorial", priority: "0.8" },
  { path: "/privacy", priority: "0.8" },
  { path: "/dmca", priority: "0.8" },
];

const escapeXml = (value: unknown): string =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

export function createSiteRoutes(prisma: PrismaClient) {
  const router = new Hono();

  router.get("/rss.xml", async (c) => {
    const games = await prisma.game.findMany({
      orderBy: { updatedAt: "desc" },
      take: 10,
    });

    const items = games
      .map((game) => {
        const link = `${SITE_URL}/game/${encodeURIComponent(webName(game.title))}`;
        const description = [game.author, game.version].filter(Boolean).join(" · ");
        return (
          `\n  <item>\n    <title>${escapeXml(game.title)}</title>\n` +
          `    <link>${escapeXml(link)}</link>\n    <guid>${escapeXml(link)}</guid>\n` +
          `    <pubDate>${new Date(game.updatedAt).toUTCString()}</pubDate>\n` +
          `    <description>${escapeXml(description)}</description>\n  </item>`
        );
      })
      .join("");

    const body =
      `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n<channel>\n  <title>NDS-Shop</title>\n` +
      `  <link>${SITE_URL}</link>\n  <description>Nouveaux jeux Nintendo DS disponibles sur NDS-Shop</description>\n` +
      `  <language>fr</language>\n  <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>` +
      `${items}\n</channel>\n</rss>`;

    return c.body(body, 200, {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=600",
    });
  });

  router.get("/sitemap.xml", async (c) => {
    const games = await prisma.game.findMany({
      select: { title: true, updatedAt: true },
      orderBy: { title: "asc" },
    });

    const staticUrls = STATIC_PAGES.map(
      (page) => `\n<url><loc>${SITE_URL}${page.path}</loc><priority>${page.priority}</priority></url>`,
    ).join("");

    const gameUrls = games
      .map((game) => {
        const slug = encodeURIComponent(webName(game.title));
        const lastmod = game.updatedAt
          ? `<lastmod>${game.updatedAt.toISOString().slice(0, 10)}</lastmod>`
          : "";
        return `\n<url><loc>${SITE_URL}/game/${slug}</loc>${lastmod}<priority>0.9</priority></url>`;
      })
      .join("");

    const body =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${staticUrls}${gameUrls}\n</urlset>`;

    return c.body(body, 200, {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=600",
    });
  });

  return router;
}
