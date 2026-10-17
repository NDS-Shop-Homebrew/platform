import { generateGamesJson, generateMdFiles, updateScreenshotsFromDisk, generateDsiDbTxt } from './build.js';
import { generateFullBuild } from './generate-full.js';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const docsDir = resolve(__dirname, '..', '..', '..', 'db-nds-shop', 'frontend', 'public');

const command = process.argv[2];

async function main() {
  switch (command) {
    case 'generate:md':
      await generateMdFiles(docsDir);
      break;
    case 'generate:games':
      await generateGamesJson(resolve(docsDir, 'games.json'));
      break;
    case 'update:screenshots':
      await updateScreenshotsFromDisk(resolve(docsDir, 'assets', 'images', 'screenshots'));
      break;
    case 'generate:dbtxt':
      await generateDsiDbTxt(resolve(docsDir, 'db.txt'));
      break;
    case 'build':
    default:
      await generateFullBuild(docsDir);
      await generateMdFiles(docsDir);
      break;
  }
  process.exit(0);
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});