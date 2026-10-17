// Identifiant web d'un jeu.
//
// ⚠️ Doit rester identique à `webName` dans `apps/api/src/services/catalog.ts`
// (source de vérité du slug utilisé par le catalogue, les exports et les QR).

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

/** Identifiant web canonique + extension `.json` (contrat de l'admin). */
export function webFileName(title: string): string {
  return `${webName(title)}.json`;
}
