import { PrismaClient } from '@nds-shop-homebrew/prisma';
import fs from 'fs';
import path from 'path';

const prisma = new PrismaClient();

function webName(name: string): string {
  const unidecode = (str: string) => str.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const decoded = unidecode(name).toLowerCase();
  let out = '';
  for (const letter of decoded) {
    if (/[a-z0-9-_]/.test(letter)) out += letter;
    else if (letter === '.' || letter === ' ') out += '-';
  }
  return out;
}

export async function generateGamesJson(outputPath: string) {
  const games = await prisma.game.findMany({
    include: { screenshots: true, downloads: true, scripts: true },
  });

  const gamesJson = games.map(g => ({
    title: g.title,
    author: g.author,
    developer: g.developer,
    publisher: g.publisher,
    version: g.version,
    titleId: g.titleId,
    systems: JSON.parse(g.systems),
    genres: JSON.parse(g.genres),
    categories: JSON.parse(g.categories),
    color: g.color,
    color_bg: g.colorBg,
    priority: g.priority,
    stars: g.stars,
    icon: g.iconUrl,
    image: g.imageUrl,
    boxart: g.boxartUrl,
    downloads: Object.fromEntries(g.downloads.map(d => [d.filename, { url: d.url, size: Number(d.size) }])),
    screenshots: g.screenshots.map(s => ({ url: s.url, order: s.order })),
    scripts: g.scripts.map(s => ({ type: s.type, file: s.file, output: s.output })),
  }));

  fs.writeFileSync(outputPath, JSON.stringify(gamesJson, null, 2));
  console.log(`Generated: ${outputPath}`);
}

export async function generateMdFiles(docsDir: string) {
  const games = await prisma.game.findMany({
    include: { screenshots: true, downloads: true, scripts: true },
  });

  const dsDir = path.join(docsDir, '_ds');
  if (!fs.existsSync(dsDir)) fs.mkdirSync(dsDir, { recursive: true });

  for (const game of games) {
    const slug = webName(game.title);
    const mdPath = path.join(dsDir, `${slug}.md`);

    const frontmatter = {
      title: game.title,
      author: game.author,
      developer: game.developer,
      publisher: game.publisher,
      version: game.version,
      titleId: game.titleId,
      systems: JSON.parse(game.systems),
      genres: JSON.parse(game.genres),
      categories: JSON.parse(game.categories),
      color: game.color,
      color_bg: game.colorBg,
      priority: game.priority,
      stars: game.stars,
      icon: game.iconUrl,
      image: game.imageUrl,
      boxart: game.boxartUrl,
      downloads: Object.fromEntries(game.downloads.map(d => [d.filename, { url: d.url, size: Number(d.size) }])),
      screenshots: game.screenshots.map(s => ({ url: s.url, order: s.order })),
      scripts: game.scripts.map(s => ({ type: s.type, file: s.file, output: s.output })),
    };

    const content = `---\n${JSON.stringify(frontmatter, null, 2).replace(/^\{|\}$/g, '').replace(/"/g, '').replace(/:/g, ': ')}\n---`;
    fs.writeFileSync(mdPath, content);
    console.log(`Generated: ${mdPath}`);
  }
}

export async function updateScreenshotsFromDisk(shotsDir: string) {
  const games = await prisma.game.findMany({
    select: { id: true, title: true, titleId: true },
  });
  const slugToGame = new Map(games.map(g => [webName(g.title), g]));
  
  const shotDirs = fs.readdirSync(shotsDir);
  for (const dir of shotDirs) {
    const game = slugToGame.get(dir);
    if (!game) continue;

    const dirPath = path.join(shotsDir, dir);
    const files = fs.readdirSync(dirPath).filter(f => f.endsWith('.png')).sort();
    
    await prisma.gameScreenshot.deleteMany({ where: { gameId: game.id } });
    
    for (let i = 0; i < files.length; i++) {
      await prisma.gameScreenshot.create({
        data: {
          gameId: game.id,
          url: `/assets/images/screenshots/${dir}/${files[i]}`,
          order: i,
        },
      });
    }
    console.log(`Updated ${files.length} screenshots for ${game.title}`);
  }
}

export async function generateDsiDbTxt(outputPath: string) {
  const games = await prisma.game.findMany({
    include: { screenshots: true, downloads: true },
  });

  const lines = games
    .flatMap(game => 
      game.downloads
        .filter(d => d.filename.toLowerCase().endsWith('.nds'))
        .map(dl => {
          const boxart = game.screenshots[0]?.url || '';
          return [
            game.title,
            JSON.parse(game.systems)[0],
            game.version,
            game.version,
            game.author,
            dl.url,
            dl.filename,
            dl.size.toString(),
            boxart,
          ].join('\t');
        })
    )
    .join('\n');

  fs.writeFileSync(outputPath, `1\n\t\n${lines}\n`);
  console.log(`Generated DSi db.txt: ${lines.split('\n').length} entries`);
}

export async function fullBuild(docsDir: string) {
  console.log('=== Starting full build ===');
  await generateMdFiles(docsDir);
  await generateGamesJson(path.join(docsDir, 'games.json'));
  await updateScreenshotsFromDisk(path.join(docsDir, 'assets', 'images', 'screenshots'));
  await generateDsiDbTxt(path.join(docsDir, 'db.txt'));
  console.log('=== Build complete ===');
}