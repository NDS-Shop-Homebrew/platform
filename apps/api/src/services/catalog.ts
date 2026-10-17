// Sérialisation du catalogue.
//
// Une seule définition de l'entrée, partagée par le générateur d'exports et par
// l'API console, afin que les deux produisent toujours la même structure.

import { createHash } from "node:crypto";

export const PUBLIC_URL = (process.env.SITE_URL || "https://db-nds-shop.fr").replace(/\/+$/, "");

export interface CatalogEntry {
  [key: string]: unknown;
}

/**
 * Convertit un titre ou un nom de fichier en identifiant web.
 * Garde les caractères alphanumériques, l'underscore et le tiret ; les espaces
 * et les points deviennent des tirets, le reste est supprimé.
 */
export function webName(name: string): string {
  const normalized = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  let out = "";
  for (const char of normalized) {
    if ("abcdefghijklmnopqrstuvwxyz0123456789-_".includes(char)) out += char;
    else if (char === "." || char === " ") out += "-";
  }
  return out;
}

export function safeArray(value: string | null | undefined, fallback: string[]): string[] {
  if (!value) return fallback;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function normalizeUrl(url: string | null | undefined, publicUrl: string = PUBLIC_URL): string {
  if (!url) return "";
  // URL relative (chemin du site) : rattachée à l'origine publique.
  if (url.startsWith("/") && !url.startsWith("//")) {
    return `${publicUrl.replace(/\/+$/, "")}${url}`;
  }
  const siteHost = process.env.SITE_URL ? new URL(process.env.SITE_URL).hostname : "";
  try {
    const parsed = new URL(url);
    if (
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      (siteHost && parsed.hostname === siteHost)
    ) {
      return `${publicUrl}${parsed.pathname}${parsed.search}`;
    }
  } catch {
    // URL relative : renvoyée telle quelle.
  }
  return url;
}

export function sizeStr(bytes: number | null | undefined): string {
  if (bytes == null || Number.isNaN(bytes)) return "";
  const labels = ["o", "Kio", "Mio", "Gio", "Tio"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < labels.length - 1) {
    value /= 1024;
    index++;
  }
  return `${index === 0 ? value : value.toFixed(1)} ${labels[index]}`;
}

/** Construit le plan de QR codes, une image par téléchargement NDS/DSi. */
export function buildQrMap(game: any, publicUrl: string = PUBLIC_URL): Record<string, string> {
  const qr: Record<string, string> = {};
  for (const download of game.downloads ?? []) {
    if (!/\.(nds|dsi)$/i.test(download.filename)) continue;
    if (!normalizeUrl(download.url, publicUrl)) continue;
    qr[download.filename] =
      `${publicUrl}/api/v1/assets/qr/${encodeURIComponent(webName(download.filename) + ".png")}`;
  }
  return qr;
}

/** Sérialise un jeu (avec `downloads`, `screenshots`, `scripts`) en entrée catalogue. */
export function toCatalogEntry(game: any, options: { publicUrl?: string } = {}): CatalogEntry {
  const publicUrl = options.publicUrl || PUBLIC_URL;
  const iconUrl = normalizeUrl(game.iconUrl, publicUrl);
  const imageUrl = normalizeUrl(game.imageUrl, publicUrl) || iconUrl;

  const downloads = Object.fromEntries(
    (game.downloads ?? []).map((d: any) => {
      const size = d.size != null ? Number(d.size) : null;
      return [d.filename, { url: normalizeUrl(d.url, publicUrl), size, size_str: sizeStr(size) }];
    }),
  );

  return {
    title: game.title,
    fileName: webName(game.title),
    description: game.descriptionMd || "",
    author: game.author || "",
    developer: game.developer || "",
    publisher: game.publisher || "",
    version: game.version || "",
    titleId: game.titleId || "",
    systems: safeArray(game.systems, ["DS"]),
    genres: safeArray(game.genres, []),
    categories: safeArray(game.categories, ["game"]),
    color: game.color || "",
    color_bg: game.colorBg || "",
    priority: game.priority,
    stars: game.stars,
    layout: "app",
    icon: iconUrl,
    image: imageUrl,
    boxart: normalizeUrl(game.boxartUrl, publicUrl),
    // Index d'icône dans l'atlas (renseigné par la route catalogue) ; -1 = pas d'icône.
    icon_index: -1,
    sheet_index: 0,
    updated: game.updatedAt instanceof Date ? game.updatedAt.toISOString() : String(game.updatedAt ?? ""),
    downloads,
    screenshots: (game.screenshots ?? []).map((s: any, index: number) => ({
      description: index === 0 ? "Boxart" : "Screenshot",
      url: normalizeUrl(s.url, publicUrl),
    })),
    scripts: (game.scripts ?? []).map((s: any) => ({ type: s.type, file: s.file, output: s.output })),
    qr: buildQrMap(game, publicUrl),
  };
}

/** ETag stable dérivé du contenu. */
export function etagFor(value: unknown): string {
  const hash = createHash("sha1").update(JSON.stringify(value)).digest("hex");
  return `"${hash}"`;
}

/**
 * Métadonnées du store console (NDS-Shop), servies avec le catalogue pour que
 * les clients sachent où récupérer l'atlas d'icônes sans rien coder en dur.
 */
export function storeMeta(publicUrl: string = PUBLIC_URL) {
  const base = `${publicUrl.replace(/\/+$/, "")}/api/v1/assets/unistore`;
  return {
    title: "NDS-Shop",
    author: "NDS-Shop-Homebrew",
    description: "Boutique et catalogue de jeux Nintendo DS pour 3DS et DSi",
    sheet: `${base}/db-nds-shop.t3x`,
    sheet_dsi: `${base}/db-nds-shop.tdx`,
    icon: `${base}/icon.png`,
    cover: `${base}/cover.png`,
  };
}
