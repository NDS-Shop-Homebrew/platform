import { API_BASE_URL } from "../config";

// Le catalogue vient de l'API (la base est la source de vérité), plus d'un
// games.json statique. On parcourt les pages pour tout récupérer.

export async function fetchGames(): Promise<any[]> {
  const limit = 200;
  const all: any[] = [];
  let page = 1;

  for (;;) {
    const res = await fetch(`${API_BASE_URL}/v1/catalog?page=${page}&limit=${limit}`);
    if (!res.ok) throw new Error(`Catalogue indisponible (${res.status})`);
    const data = await res.json();
    const entries: any[] = data.entries ?? [];
    all.push(...entries);

    if (entries.length === 0 || all.length >= (data.total ?? all.length)) break;
    page++;
    if (page > 50) break;
  }

  return all;
}

export async function fetchGame(id: string): Promise<any | null> {
  const res = await fetch(`${API_BASE_URL}/v1/entries/${encodeURIComponent(id)}`);
  if (!res.ok) return null;
  return res.json();
}
