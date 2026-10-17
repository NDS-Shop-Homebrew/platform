// unistore.ts — Formatage conforme UniStore v3 avec révision incrémentale (+1)

import * as fs from "fs";
import * as path from "path";

export const PUBLIC_URL = process.env.SITE_URL || "https://db-nds-shop.fr";

export interface StoreEntry {
  title: string;
  titleId?: string;
  version?: string;
  publisher?: string;
  developer?: string;
  iconIndex: number;
  rom: string;
  size: number;
  url: string;
  description?: string;
  screenshots?: { url: string; description?: string }[];
}

export interface UniStoreConfig {
  title: string;
  author: string;
  description: string;
  url: string;
  sheetURL?: string;
  sheetURLDsi?: string;
  iconURL?: string;
  coverURL?: string;
}

export class UniStore {
  private entries: any[] = [];
  private config: UniStoreConfig;

  constructor(config: UniStoreConfig) {
    this.config = config;
  }

  append(entry: StoreEntry): void {
    const safeDesc = entry.description?.trim() || `Jeu Nintendo DS : ${entry.title}`;

    this.entries.push({
      info: {
        title: entry.title,
        author: entry.developer || entry.publisher || "Nintendo DS",
        description: safeDesc,
        version: entry.version || "1.0.0",
        last_updated: new Date().toISOString().split("T")[0],
        category: ["game"],
        console: ["NDS", "DSi", "3DS"],
        screenshots:
          entry.screenshots && entry.screenshots.length > 0
            ? entry.screenshots.map((s) => ({
                url: s.url,
                description: s.description || "Capture",
              }))
            : [],
        releasenotes: "",
        license: "Proprietary",
        wiki: "",
        icon_index: entry.iconIndex,
      },
      download: {
        url: entry.url,
        file: entry.rom,
        size: entry.size,
        message: `Installation de ${entry.title}...`,
        script: [
          {
            type: "downloadFile",
            file: entry.url,
            output: `/roms/nds/${entry.rom}`,
          },
        ],
      },
    });
  }

  save(unistorePath: string, jsonPath: string): void {
    let currentRevision = 1;

    if (fs.existsSync(unistorePath)) {
      try {
        const oldContent = JSON.parse(fs.readFileSync(unistorePath, "utf8"));
        if (oldContent?.storeInfo?.revision !== undefined) {
          const oldRev = Number(oldContent.storeInfo.revision);
          currentRevision = oldRev > 1000000 ? 1 : oldRev + 1;
        }
      } catch {
        currentRevision = 1;
      }
    }

    const data = {
      storeInfo: {
        title: this.config.title,
        author: this.config.author,
        description: this.config.description,
        url: this.config.url,
        file: path.basename(unistorePath),
        sheet: this.config.sheetURL || `${PUBLIC_URL}/api/v1/assets/unistore/db-nds-shop.t3x`,
        sheet_dsi: this.config.sheetURLDsi || `${PUBLIC_URL}/api/v1/assets/unistore/db-nds-shop.tdx`,
        icon: this.config.iconURL || `${PUBLIC_URL}/api/v1/assets/unistore/icon.png`,
        cover: this.config.coverURL || `${PUBLIC_URL}/api/v1/assets/unistore/cover.png`,
        version: 3,
        revision: currentRevision,
      },
      storeContent: this.entries,
    };

    fs.writeFileSync(unistorePath, JSON.stringify(data), "utf8");

    fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2), "utf8");
  }
}