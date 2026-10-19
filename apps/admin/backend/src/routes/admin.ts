import express from "express";
import fs from "fs";
import path from "path";
import prisma from "../lib/prisma.ts";
import { requireAdmin, requireAuth } from "../middleware/auth.ts";
import { webFileName } from "../lib/slug.ts";

const router = express.Router();

// Racine de stockage par défaut, hors Docker : <racine du monorepo>/storage.
// Les conteneurs la fixent explicitement (/app/storage) via la composition.
function storageBase(): string {
  return (
    process.env.STORAGE_PATH ||
    path.resolve(process.cwd(), "..", "..", "..", "storage")
  );
}

const FORWARDER_PATH =
  process.env.FORWARDER_PATH || path.join(storageBase(), "forwarder");
const SCREENSHOTS_PATH =
  process.env.SCREENSHOTS_PATH || path.join(storageBase(), "screenshots");
const ROMS_PATH = process.env.ROMS_PATH || path.join(storageBase(), "roms", "nds");
const BUILD_LOG = path.join(
  path.dirname(new URL(import.meta.url).pathname),
  "../../build.log"
);

// Discord (bot pour lister les membres du serveur)
const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN || "";
const DISCORD_GUILD_ID = process.env.DISCORD_GUILD_ID || "";
const TEAM_MEMBERS_FILE =
  process.env.TEAM_MEMBERS_FILE || path.join(storageBase(), "team-members.json");

const discordApi = async (path: string): Promise<any> => {
  const r = await fetch(`https://discord.com/api/v10${path}`, {
    headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` },
  });
  if (!r.ok) throw new Error(`Discord ${r.status}`);
  return r.json();
};

const safeArray = (value?: string | null): string[] => {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

function countFiles(dir: string, ext: string): number {
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith(ext)).length;
  } catch {
    return 0;
  }
}

function countDirs(dir: string): number {
  try {
    return fs.readdirSync(dir).filter((d) => fs.statSync(path.join(dir, d)).isDirectory()).length;
  } catch {
    return 0;
  }
}

// Téléchargements .nds / .cia sur N jours, depuis la table DownloadLog (source
// de vérité : c'est l'API qui journalise les téléchargements).
async function downloadCounts(days = 30) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const dateLabel = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  const counts = {
    total: 0, today: 0, nds: 0, cia: 0, byGame: {} as Record<string, number>, last7: [0,0,0,0,0,0,0],
    last30: Array.from({ length: days }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (days - 1 - i));
      return { date: dateLabel(d), total: 0, nds: 0, cia: 0 };
    }),
  };

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const since = new Date(todayStart.getTime() - (days - 1) * 86400000);

  const rows = await prisma.downloadLog.findMany({
    where: { createdAt: { gte: since } },
    select: { game: true, createdAt: true },
  });

  for (const row of rows) {
    const file = row.game || "";
    const isNds = file.toLowerCase().endsWith(".nds");
    const isCia = file.toLowerCase().endsWith(".cia");

    counts.total++;
    if (row.createdAt >= todayStart) counts.today++;
    if (isNds) counts.nds++;
    else if (isCia) counts.cia++;

    const name = file.split("/").pop() || "?";
    counts.byGame[name] = (counts.byGame[name] || 0) + 1;

    for (let i = 0; i < 7; i++) {
      if (row.createdAt.getTime() >= todayStart.getTime() - i * 86400000) {
        counts.last7[i]++;
        break;
      }
    }

    // Écart en jours calendaires (0 = aujourd'hui, 1 = hier, …).
    const rowDay = new Date(row.createdAt.getFullYear(), row.createdAt.getMonth(), row.createdAt.getDate());
    const dayIdx = Math.round((todayStart.getTime() - rowDay.getTime()) / 86400000);
    if (dayIdx >= 0 && dayIdx < days) {
      const slot = counts.last30[days - 1 - dayIdx];
      slot.total++;
      if (isNds) slot.nds++;
      else if (isCia) slot.cia++;
    }
  }

  return counts;
}

// GET /api/admin/stats — dashboard complet
router.get("/stats", requireAuth, async (_req, res) => {
  try {
    const [users, forwarders, screenshots, roms, buildLog, userRows, gameRows, downloads] = await Promise.all([
      prisma.user.count(),
      Promise.resolve(countFiles(FORWARDER_PATH, ".cia")),
      Promise.resolve(countDirs(SCREENSHOTS_PATH)),
      Promise.resolve(countFiles(ROMS_PATH, ".nds")),
      fs.existsSync(BUILD_LOG) ? fs.readFileSync(BUILD_LOG, "utf8") : "",
      prisma.user.findMany({ select: { createdAt: true } }),
      prisma.game.findMany({
        include: { downloads: true, screenshots: true },
        orderBy: { updatedAt: "desc" },
      }),
      downloadCounts(30),
    ]);

    const games = gameRows.length;

    // Jeux incomplets : manque ROM, icône ou boxart
    let incomplete = 0, noRom = 0, noIcon = 0, noBoxart = 0;
    const incompleteGames: { title: string; fileName: string; noRom: boolean; noIcon: boolean; noBoxart: boolean }[] = [];
    const titleByRom: Record<string, string> = {};
    const versionCounts: Record<string, number> = {};
    const systemCounts: Record<string, number> = {};
    const categoryCounts: Record<string, number> = {};
    const gamesByMonth: Record<string, number> = {};

    for (const g of gameRows) {
      const hasRom = g.downloads.some((d) => /\.nds$/i.test(d.filename));
      const hasIcon = !!g.iconUrl;
      const hasBoxart = g.screenshots.length > 0;

      if (!hasRom) noRom++;
      if (!hasIcon) noIcon++;
      if (!hasBoxart) noBoxart++;
      if (!hasRom || !hasIcon || !hasBoxart) {
        incomplete++;
        incompleteGames.push({ title: g.title, fileName: webFileName(g.title), noRom: !hasRom, noIcon: !hasIcon, noBoxart: !hasBoxart });
      }

      for (const d of g.downloads) {
        titleByRom[d.filename.split("/").pop() || d.filename] = g.title;
      }
      const ver = g.version || "?";
      versionCounts[ver] = (versionCounts[ver] || 0) + 1;
      for (const s of safeArray(g.systems)) systemCounts[s] = (systemCounts[s] || 0) + 1;
      for (const c of safeArray(g.categories)) categoryCounts[c] = (categoryCounts[c] || 0) + 1;
      const m = g.updatedAt.toISOString().slice(0, 7);
      gamesByMonth[m] = (gamesByMonth[m] || 0) + 1;
    }

    const recentGames = gameRows
      .slice(0, 8)
      .map((g) => ({ title: g.title, updated: g.updatedAt.toISOString() }));

    const usersByMonth: Record<string, number> = {};
    for (const u of userRows) {
      const m = u.createdAt.toISOString().slice(0, 7);
      usersByMonth[m] = (usersByMonth[m] || 0) + 1;
    }

    const byGame: Record<string, number> = {};
    for (const [file, n] of Object.entries(downloads.byGame)) {
      const title = titleByRom[file] || file;
      byGame[title] = (byGame[title] || 0) + n;
    }
    const topGames = Object.entries(byGame)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([title, count]) => ({ title, count }));

    // Le header du build est la PREMIÈRE ligne : "[date] SUCCESS" ou "[date] FAILED"
    const buildLines = buildLog.split("\n").filter((l) => l.trim());
    const header = buildLines[0] || null;
    const lastBuildAt = header ? (header.match(/\[(.*?)\]/) || [])[1] : null;
    const lastBuildOk = header?.includes("SUCCESS") ?? null;
    const buildLogTail = buildLines.slice(-60).join("\n");

    res.json({
      users,
      games,
      forwarders,
      screenshots,
      roms,
      incomplete,
      noRom,
      noIcon,
      noBoxart,
      incompleteGames,
      recentGames,
      downloads,
      topGames,
      versionCounts,
      systemCounts,
      categoryCounts,
      gamesByMonth,
      usersByMonth,
      lastBuild: { at: lastBuildAt, ok: lastBuildOk },
      buildLog: buildLogTail,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/users — liste (admin seulement)
router.get("/users", requireAdmin, async (_req, res) => {
  const users = await prisma.user.findMany({
    select: { id: true, username: true, name: true, email: true, role: true, banned: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  res.json(users);
});

// ---- Demandes de jeux (table game_request) ----

// GET /api/admin/requests — liste publique des demandes en attente
router.get("/requests", requireAuth, async (_req, res) => {
  try {
    const rows = await prisma.gameRequest.findMany({
      include: { _count: { select: { votes: true } } },
      orderBy: [{ votes: { _count: "desc" } }, { createdAt: "desc" }],
    });
    res.json(
      rows.map((r) => ({
        id: r.id,
        title: r.title,
        systems: r.systems,
        note: r.note,
        requester: r.requesterName,
        createdAt: r.createdAt,
        votes: r._count.votes,
      })),
    );
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/admin/requests/:id — suppression manuelle (admin seulement)
router.delete("/requests/:id", requireAdmin, async (req, res) => {
  try {
    await prisma.gameRequest.delete({ where: { id: String(req.params.id) } });
    res.json({ ok: true });
  } catch {
    res.status(404).json({ error: "Demande introuvable" });
  }
});

// ---- Discord / Équipe ----

// GET /api/admin/discord/guild — infos du serveur Discord
router.get("/discord/guild", requireAdmin, async (_req, res) => {
  try {
    const g = await discordApi(`/guilds/${DISCORD_GUILD_ID}?with_counts=true`);
    res.json({
      id: g.id,
      name: g.name,
      icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png` : null,
      memberCount: g.approximate_member_count,
      presenceCount: g.approximate_presence_count,
      description: g.description,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/discord/members — liste les membres du serveur
router.get("/discord/members", requireAdmin, async (_req, res) => {
  try {
    const members = await discordApi(`/guilds/${DISCORD_GUILD_ID}/members?limit=1000`);
    const users = members
      .filter((m: any) => !m.user.bot)
      .map((m: any) => ({
        id: m.user.id,
        username: m.user.username,
        global_name: m.user.global_name || m.user.username,
        avatar: m.user.avatar
          ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png`
          : null,
        nick: m.nick || null,
        roles: m.roles,
      }));
    res.json(users);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/discord/team — lecture de la sélection
router.get("/discord/team", requireAdmin, (_req, res) => {
  try {
    if (!fs.existsSync(TEAM_MEMBERS_FILE))
      return res.json({ members: [], updatedAt: null });
    const data = JSON.parse(fs.readFileSync(TEAM_MEMBERS_FILE, "utf8"));
    // Rétrocompat : ancien format { discordIds: [] }
    if (Array.isArray(data.discordIds)) {
      return res.json({
        members: data.discordIds.map((id: string) => ({ id, role: "" })),
        updatedAt: data.updatedAt ?? null,
      });
    }
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/discord/team — sauvegarde la sélection (membres + rôles, ordre préservé)
router.post("/discord/team", requireAdmin, (req, res) => {
  try {
    const { members } = req.body || {};
    if (!Array.isArray(members)) {
      return res.status(400).json({ error: "members (array) requis" });
    }
    const clean = members
      .map((m: any) => ({
        id: typeof m?.id === "string" ? m.id : "",
        role: typeof m?.role === "string" ? m.role.trim() : "",
      }))
      .filter((m: { id: string }) => m.id)
      .filter(
        (m: { id: string }, i: number, arr: { id: string }[]) =>
          arr.findIndex((x) => x.id === m.id) === i
      );
    const data = { members: clean, updatedAt: new Date().toISOString() };
    fs.mkdirSync(path.dirname(TEAM_MEMBERS_FILE), { recursive: true });
    fs.writeFileSync(TEAM_MEMBERS_FILE, JSON.stringify(data, null, 2));
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
