import path from "node:path";
import { defaultOutDir, generateCatalog } from "./generate.js";
import { syncScreenshotsFromDisk } from "./sync-screenshots.js";

const command = process.argv[2] || "build";
const outDir = process.env.DOCS_DIR || defaultOutDir();

async function main() {
  switch (command) {
    case "sync:screenshots":
      await syncScreenshotsFromDisk(path.join(outDir, "assets", "images", "screenshots"));
      break;
    case "build:priority":
      await generateCatalog({ outDir, priorityOnly: true });
      break;
    case "build":
    default:
      await generateCatalog({ outDir });
      break;
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
