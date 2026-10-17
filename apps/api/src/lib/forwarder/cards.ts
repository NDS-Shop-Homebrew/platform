export interface ForwarderCard {
  name: string;
  gamepath_location: number;
  gamepath_length: number;
  banner_location: number;
}

export function parseCard(text: string): ForwarderCard {
  const map: Record<string, string> = {};

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const idx = trimmed.indexOf("=");
    if (idx <= 0) continue;

    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim();
    map[key] = val;
  }

  return {
    name: map.name || "Unknown Card",
    gamepath_location: parseInt(map.gamepath_location || "0", 16),
    gamepath_length: parseInt(map.gamepath_length || "0", 10),
    banner_location: parseInt(map.banner_location || "0", 16),
  };
}