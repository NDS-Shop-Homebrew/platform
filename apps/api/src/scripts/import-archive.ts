import { PrismaClient } from '@nds-shop-homebrew/prisma';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const prisma = new PrismaClient();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

const parseSize = (size: any): bigint | null => {
  if (size === null || size === undefined || size === '') return null;
  const n = Number(size);
  return isNaN(n) ? null : BigInt(Math.floor(n));
};

async function importArchive() {
  console.log('=== Démarrage de l\'importation de l\'archive JSON ===');

  const archiveDir = path.resolve(__dirname, '..', '..', '..', 'db-nds-shop', 'archive');
  if (!fs.existsSync(archiveDir)) {
    console.error(`Le dossier archive n'existe pas : ${archiveDir}`);
    process.exit(1);
  }

  const files = fs.readdirSync(archiveDir).filter(f => f.endsWith('.json'));
  console.log(`Fichiers trouvés : ${files.length}`);

  let successCount = 0;
  let skipCount = 0;
  let errorCount = 0;

  for (const file of files) {
    const filePath = path.join(archiveDir, file);
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const data = JSON.parse(raw);

      const title = data.title;
      if (!title) {
        console.warn(`[SKIP] Titre manquant dans ${file}`);
        skipCount++;
        continue;
      }

      const id = slugify(title);
      const titleId = data.titleId || null;

      const existing = await prisma.game.findFirst({
        where: {
          OR: [
            { id },
            ...(titleId ? [{ titleId }] : []),
          ],
        },
      });

      if (existing) {
        console.log(`[EXISTANT] "${title}" (ID: ${existing.id})`);
        skipCount++;
        continue;
      }

      const rawDownloads = data.downloads || {};
      const downloadsCreate = Object.entries(rawDownloads).map(([fileName, dl]: [string, any]) => ({
        filename: fileName,
        url: dl.url || '',
        size: parseSize(dl.size),
        type: fileName.toLowerCase().endsWith('.cia') ? 'cia' : 'nds',
      }));

      const rawScreenshots: any[] = Array.isArray(data.screenshots) ? data.screenshots : [];
      const screenshotsCreate = rawScreenshots.map((ss, idx) => ({
        url: typeof ss === 'string' ? ss : ss.url,
        order: typeof ss === 'object' && ss.order != null ? Number(ss.order) : idx,
      }));

      const rawScripts = data.scripts || {};
      const scriptsCreate: { name: string; type: string; file: string; output: string | null }[] = [];

      if (Array.isArray(rawScripts)) {
        rawScripts.forEach(s => {
          scriptsCreate.push({
            name: title,
            type: s.type || 'downloadFile',
            file: s.file || '',
            output: s.output || null,
          });
        });
      } else {
        Object.entries(rawScripts).forEach(([name, actions]: [string, any]) => {
          if (Array.isArray(actions)) {
            actions.forEach(action => {
              scriptsCreate.push({
                name,
                type: action.type || 'downloadFile',
                file: action.file || '',
                output: action.output || null,
              });
            });
          }
        });
      }

      await prisma.game.create({
        data: {
          id,
          title,
          titleId,
          systems: JSON.stringify(data.systems || ['DS']),
          genres: JSON.stringify(data.genres || []),
          categories: JSON.stringify(data.categories || ['game']),
          color: data.color || null,
          colorBg: data.color_bg || data.colorBg || null,
          priority: Boolean(data.priority),
          stars: Number(data.stars || 0),
          iconUrl: data.icon || data.iconUrl || null,
          imageUrl: data.image || data.imageUrl || null,
          boxartUrl: data.boxart || data.boxartUrl || null,
          author: data.author || null,
          developer: data.developer || null,
          publisher: data.publisher || null,
          version: data.version || null,
          descriptionMd: data.description || data.descriptionMd || null,
          downloads: { create: downloadsCreate },
          screenshots: { create: screenshotsCreate },
          scripts: { create: scriptsCreate },
        },
      });

      console.log(`[OK] Importé : "${title}"`);
      successCount++;
    } catch (err: any) {
      console.error(`[ERREUR] Impossible d'importer ${file}:`, err.message);
      errorCount++;
    }
  }

  console.log('\n=== Bilan de l\'importation ===');
  console.log(`Importés avec succès : ${successCount}`);
  console.log(`Déjà existants / ignorés : ${skipCount}`);
  console.log(`Erreurs : ${errorCount}`);

  await prisma.$disconnect();
}

importArchive().catch(e => {
  console.error(e);
  process.exit(1);
});