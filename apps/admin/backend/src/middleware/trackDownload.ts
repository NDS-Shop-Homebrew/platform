import { Request, Response, NextFunction } from "express";
import prisma from "../lib/prisma.js";

// Track les téléchargements de ROMs (.nds/.cia) dans la BDD
// ponytail: non bloquant — si la BDD est down, le téléchargement marche quand même
export async function trackDownload(req: Request, res: Response, next: NextFunction) {
  const rawFile = req.params.file;
  const file = Array.isArray(rawFile) ? rawFile[0] : rawFile;
  if (!file || !/\.(nds|cia)$/i.test(file)) return next();
  try {
    const title = req.query.title as string | undefined;
    const rawUserAgent = req.headers["user-agent"];
    const userAgent = (Array.isArray(rawUserAgent) ? rawUserAgent[0] : rawUserAgent) || null;
    const ip = req.ip?.replace(/^::ffff:/, "") || null;
    await prisma.downloadLog.create({
      data: {
        game: file,
        title: title || undefined,
        userAgent: userAgent || undefined,
        ip: ip || undefined,
      },
    });
  } catch (err) {
    console.error("⚠️ Tracking download échoué:", err);
  } finally {
    next();
  }
}
