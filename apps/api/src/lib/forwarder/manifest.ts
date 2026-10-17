// Builds the list of ROMs to turn into forwarders from a db-nds-shop
// "source/apps" folder (one JSON per game, with a "downloads" object and an
// install "scripts" object).

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const LOCAL = /^https:\/\/db-nds-shop\.fr\//i;

export interface ManifestEntry {
  rom: string;
  gamepath: string;
  out: string;
}

interface ScriptStep {
  type?: string;
  file?: string;
  output?: string;
  [key: string]: unknown;
}

interface AppJson {
  scripts?: Record<string, ScriptStep[] | ScriptStep> | ScriptStep[];
  downloads?: Record<string, { url?: string; [key: string]: unknown }>;
  [key: string]: unknown;
}

function decodeName(url: string): string {
  try {
    return decodeURIComponent(url.split("/").pop() || "");
  } catch {
    return url.split("/").pop() || "";
  }
}

export function buildManifest(appsDir: string, gamePathPrefix = "/roms/nds"): ManifestEntry[] {
  const prefix = gamePathPrefix.replace(/\/+$/, "");
  const files = readdirSync(appsDir).filter((f) => f.endsWith(".json")).sort();
  const entries: ManifestEntry[] = [];

  for (const file of files) {
    const app = JSON.parse(readFileSync(path.join(appsDir, file), "utf8")) as AppJson;
    
    // Normalisation des étapes de script sous forme d'un tableau plat
    const rawScripts = app.scripts || {};
    const scripts: ScriptStep[] = Array.isArray(rawScripts)
      ? rawScripts
      : Object.values(rawScripts).flat();

    for (const [name, dl] of Object.entries(app.downloads || {})) {
      if (!/\.(nds|dsi)$/i.test(name)) continue;
      const url = dl?.url || "";
      const rom = LOCAL.test(url) ? decodeName(url) : name;

      const romStep = scripts.find((s) => s?.type === "downloadFile" && s.file === url);
      const fwStep = scripts.find(
        (s) => s?.type === "downloadFile" && /\/forwarder\//.test(s.file || "")
      );

      entries.push({
        rom,
        gamepath: romStep?.output || `${prefix}/${name}`,
        out: fwStep ? decodeName(fwStep.file || "") : `${rom.replace(/\.(nds|dsi)$/i, "")}.cia`,
      });
    }
  }

  return entries;
}