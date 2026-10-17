import fs from 'node:fs/promises';
import path from 'node:path';

const API_URL = process.env.API_URL || 'https://api.db-nds-shop.fr/api/games';
const OUTPUT_DIR = path.resolve(process.cwd(), 'dist');

async function generateUniStore() {
  console.log('🚀 [Stores] Récupération du catalogue depuis l\'API:', API_URL);

  try {
    const response = await fetch(API_URL);
    if (!response.ok) {
      throw new Error(`Erreur HTTP: ${response.status} ${response.statusText}`);
    }

    const games = await response.json();
    console.log(`📦 [Stores] ${games.length} entrées récupérées.`);

    // Structure de base d'un UniStore Universal-Updater
    const unistore = {
      storeInfo: {
        title: "NDS-Shop UniStore",
        author: "NDS-Shop-Homebrew Team",
        description: "Boutique alternative de homebrews et patchs Nintendo DS / 3DS",
        version: 1,
        fileVersion: 1,
      },
      items: games.map((game) => {
        const download = game.downloads?.[0] || {};
        return {
          title: game.title,
          author: game.author || game.developer || "Inconnu",
          description: game.descriptionMd || "Aucune description disponible.",
          category: game.categories || "Homebrew",
          file: {
            url: download.url || "",
            size: download.size || 0,
            sha256: download.sha256 || "",
          },
          icon_url: game.iconUrl || "",
          screen_url: game.imageUrl || game.boxartUrl || "",
        };
      }),
    };

    await fs.mkdir(OUTPUT_DIR, { recursive: true });
    const outputPath = path.join(OUTPUT_DIR, 'catalog.unistore');
    await fs.writeFile(outputPath, JSON.stringify(unistore, null, 2), 'utf-8');

    console.log(`✨ [Stores] Catalogue UniStore généré avec succès dans ${outputPath}`);
  } catch (error) {
    console.error('❌ [Stores] Erreur lors de la génération du UniStore:', error);
    process.exit(1);
  }
}

generateUniStore();
