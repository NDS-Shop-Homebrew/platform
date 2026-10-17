// Endpoints publics du site : statistiques, demandes de jeux, favoris,
// équipe et informations Discord.

import { Hono, type Context } from "hono";
import type { PrismaClient } from "@nds-shop-homebrew/prisma";
import fs from "node:fs";
import path from "node:path";
import { safeArray, webName } from "../services/catalog.js";
import { getSessionUser } from "../lib/session.js";
import { createRateLimiter } from "../lib/rateLimit.js";

const requestLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: "Trop de demandes. Réessaie plus tard.",
});

const botToken = () => process.env.DISCORD_BOT_TOKEN || process.env.DISCORD_TOKEN || "";
const guildId = () => process.env.DISCORD_GUILD_ID || "";
const forumName = () => process.env.DISCORD_FORUM_CHANNEL || "game-requests";

function storageBase(): string {
  return process.env.STORAGE_PATH || path.resolve(process.cwd(), "..", "..", "storage");
}

const communityFile = () =>
  process.env.COMMUNITY_DATA_FILE || path.join(storageBase(), "community.json");
const teamMembersFile = () =>
  process.env.TEAM_MEMBERS_FILE || path.join(storageBase(), "team-members.json");

interface Community {
  favorites: Record<string, string[]>;
}

function readCommunity(): Community {
  try {
    const raw = JSON.parse(fs.readFileSync(communityFile(), "utf8"));
    return { favorites: raw.favorites || {} };
  } catch {
    return { favorites: {} };
  }
}

function writeCommunity(data: Community): void {
  const file = communityFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

async function safeJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Réponse JSON invalide : ${text.slice(0, 200)}`);
  }
}

/** Statistiques de téléchargement (30 jours) à partir de la table DownloadLog. */
async function downloadStats(prisma: PrismaClient) {
  const since = new Date(Date.now() - 30 * 86400 * 1000);
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const rows = await prisma.downloadLog.findMany({
    where: { createdAt: { gte: since } },
    select: { game: true, createdAt: true },
  });

  const counts = {
    total: 0,
    today: 0,
    nds: 0,
    cia: 0,
    byGame: {} as Record<string, number>,
    last7: [0, 0, 0, 0, 0, 0, 0],
  };

  for (const row of rows) {
    const file = row.game || "";
    counts.total++;
    if (row.createdAt >= todayStart) counts.today++;
    const lower = file.toLowerCase();
    if (lower.endsWith(".nds")) counts.nds++;
    else if (lower.endsWith(".cia")) counts.cia++;

    const name = file.split("/").pop() || "?";
    counts.byGame[name] = (counts.byGame[name] || 0) + 1;

    for (let i = 0; i < 7; i++) {
      if (row.createdAt.getTime() >= todayStart.getTime() - i * 86400000) {
        counts.last7[i]++;
        break;
      }
    }
  }

  return counts;
}

function noCache(c: Context): void {
  c.header("Cache-Control", "no-cache, must-revalidate");
}

export function createStorefrontRoutes(prisma: PrismaClient) {
  const router = new Hono();

  router.get("/health", (c) => c.json({ status: "ok" }));

  router.get("/stats", async (c) => {
    noCache(c);
    const games = await prisma.game.findMany({
      select: { title: true, systems: true, updatedAt: true, downloads: { select: { filename: true } } },
    });
    const dl = await downloadStats(prisma);

    const bySystem: Record<string, number> = {};
    const byGame: Record<string, number> = {};
    let lastUpdated: string | null = null;

    for (const game of games) {
      for (const system of safeArray(game.systems, ["DS"])) {
        bySystem[system] = (bySystem[system] || 0) + 1;
      }

      let hits = 0;
      for (const download of game.downloads) {
        hits += dl.byGame[download.filename.split("/").pop() || download.filename] || 0;
      }
      if (hits > 0) byGame[webName(game.title)] = hits;

      const updated = game.updatedAt?.toISOString();
      if (updated && (!lastUpdated || updated > lastUpdated)) lastUpdated = updated;
    }

    return c.json({
      games: games.length,
      systems: bySystem,
      lastUpdated,
      downloads: {
        total: dl.total,
        today: dl.today,
        nds: dl.nds,
        cia: dl.cia,
        byGame,
        last7: dl.last7,
      },
    });
  });

  // --- Demandes de jeux ---

  router.get("/requests", async (c) => {
    try {
      const user = getSessionUser(c);
      const rows = await prisma.gameRequest.findMany({
        include: { votes: true },
        orderBy: [{ votes: { _count: "desc" } }, { createdAt: "desc" }],
      });
      return c.json(
        rows.map((r) => ({
          id: r.id,
          title: r.title,
          systems: r.systems,
          note: r.note,
          requester: r.requesterName,
          createdAt: r.createdAt,
          votes: r.votes.length,
          hasVoted: !!user && r.votes.some((v) => v.userId === user.id),
        })),
      );
    } catch (err) {
      console.error("GET /requests:", err);
      return c.json({ error: "Erreur serveur." }, 500);
    }
  });

  router.post("/requests/:id/vote", async (c) => {
    const user = getSessionUser(c);
    if (!user) return c.json({ error: "Connexion requise." }, 401);
    const requestId = c.req.param("id");
    try {
      const existing = await prisma.gameRequestVote.findUnique({
        where: { requestId_userId: { requestId, userId: user.id } },
      });
      if (existing) {
        await prisma.gameRequestVote.delete({
          where: { requestId_userId: { requestId, userId: user.id } },
        });
      } else {
        await prisma.gameRequestVote.create({ data: { requestId, userId: user.id } });
      }
      const count = await prisma.gameRequestVote.count({ where: { requestId } });
      return c.json({ ok: true, votes: count, hasVoted: !existing });
    } catch (err) {
      console.error("vote:", err);
      return c.json({ error: "Erreur serveur." }, 500);
    }
  });

  router.post("/request", requestLimiter, async (c) => {
    const body = await c.req.json().catch(() => ({}) as any);
    const { games, title, systems, note, lang: rawLang } = body || {};
    const noteClean = String(note || "").trim();

    const rawGames = Array.isArray(games) ? games : title ? [{ title, systems }] : [];
    const gamesClean = rawGames
      .map((g: any) => ({ title: String(g?.title || "").trim(), systems: String(g?.systems || "").trim() }))
      .filter((g: any) => g.title);

    if (gamesClean.length < 1 || gamesClean.length > 10) {
      return c.json({ error: "Entre 1 et 10 jeux requis." }, 400);
    }
    for (const g of gamesClean as any[]) {
      if (g.title.length < 2 || g.title.length > 120) {
        return c.json({ error: "Titre invalide (2 à 120 caractères)." }, 400);
      }
      if (g.systems.length > 80) {
        return c.json({ error: "Systèmes trop longs (max 80 caractères)." }, 400);
      }
    }
    if (noteClean.length > 2000) {
      return c.json({ error: "Note trop longue (max 2000 caractères)." }, 400);
    }

    const lang = String(rawLang || "fr").startsWith("en") ? "en" : "fr";
    const token = botToken();
    if (!token || !guildId()) {
      return c.json({ error: "Bot Discord non configuré." }, 503);
    }

    try {
      const channels = await fetch(
        `https://discord.com/api/v10/guilds/${guildId()}/channels`,
        { headers: { Authorization: `Bot ${token}` } },
      );
      if (!channels.ok) throw new Error(`Discord channels ${channels.status}`);
      const channelList = await safeJson<any[]>(channels);
      const forum = channelList.find((ch) => ch.type === 15 && ch.name === forumName());
      if (!forum) return c.json({ error: `Forum #${forumName()} introuvable.` }, 404);
      const pendingTag = (forum.available_tags || []).find((t: any) => t.name.includes("Demandé"));

      const requester = getSessionUser(c);

      for (const g of gamesClean as any[]) {
        const payload = {
          name: g.title.slice(0, 100),
          applied_tags: pendingTag ? [pendingTag.id] : [],
          message: {
            embeds: [
              {
                title: lang === "fr" ? "🎮 Demande de jeu" : "🎮 Game request",
                color: 0x00b0f4,
                description: `**${g.title}**${g.systems ? `\n*${g.systems}*` : ""}${noteClean ? `\n\n${noteClean}` : ""}`,
                fields: requester
                  ? [{ name: lang === "fr" ? "Demandeur" : "Requester", value: requester.id, inline: true }]
                  : [],
                footer: { text: "via db-nds-shop.fr" },
                timestamp: new Date().toISOString(),
              },
            ],
          },
        };
        const response = await fetch(`https://discord.com/api/v10/channels/${forum.id}/threads`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bot ${token}` },
          body: JSON.stringify(payload),
        });
        if (!response.ok) {
          console.error("Discord forum post:", response.status, await response.text());
          return c.json({ error: "Échec de la création du post." }, 502);
        }
      }

      await prisma.gameRequest.createMany({
        data: (gamesClean as any[]).map((g) => ({
          title: g.title,
          systems: g.systems || null,
          note: noteClean || null,
          requesterId: requester?.id ?? null,
          requesterName: requester?.username ?? null,
        })),
      });

      return c.json({ ok: true, count: gamesClean.length });
    } catch (err) {
      console.error("Discord request:", err);
      return c.json({ error: "Erreur serveur." }, 500);
    }
  });

  // --- Équipe et Discord ---

  router.get("/team", (c) => {
    try {
      if (!fs.existsSync(teamMembersFile())) return c.json({ members: [], updatedAt: null });
      const data = JSON.parse(fs.readFileSync(teamMembersFile(), "utf8"));
      if (Array.isArray(data.discordIds)) {
        return c.json({
          members: data.discordIds.map((id: string) => ({ id, role: "" })),
          updatedAt: data.updatedAt ?? null,
        });
      }
      return c.json(data);
    } catch (err: any) {
      return c.json({ error: err.message }, 500);
    }
  });

  router.get("/discord-user/:id", async (c): Promise<Response> => {
    try {
      const response = await fetch(`https://discord.com/api/v10/users/${c.req.param("id")}`, {
        headers: { Authorization: `Bot ${botToken()}` },
      });
      if (!response.ok) return c.json({ error: await safeJson(response) }, response.status as any);
      const data = await safeJson<any>(response);
      return c.json({
        id: data.id,
        username: data.username,
        global_name: data.global_name,
        discriminator: data.discriminator,
        avatar: data.avatar,
        banner: data.banner,
        accent_color: data.accent_color,
        bio: data.bio,
        public_flags: data.public_flags,
      });
    } catch (err) {
      console.error("Discord user:", err);
      return c.json({ error: "Failed to fetch from Discord" }, 500);
    }
  });

  router.get("/discord-presence/:id", async (c): Promise<Response> => {
    try {
      const response = await fetch(`https://api.lanyard.rest/v1/users/${c.req.param("id")}`);
      if (response.status === 404) return c.json({ discord_status: "offline", activities: [] });
      if (!response.ok) return c.json({ error: "Failed to fetch Lanyard" }, response.status as any);
      const data = await safeJson<any>(response);
      return c.json(data.data);
    } catch (err) {
      console.error("Lanyard presence:", err);
      return c.json({ error: "Failed to fetch presence" }, 500);
    }
  });

  router.get("/discord-guild", async (c): Promise<Response> => {
    if (!guildId()) return c.json({ error: "Bot Discord non configuré." }, 503);
    try {
      const response = await fetch(
        `https://discord.com/api/v10/guilds/${guildId()}?with_counts=true`,
        { headers: { Authorization: `Bot ${botToken()}` } },
      );
      if (!response.ok) return c.json({ error: "Failed to fetch guild" }, response.status as any);
      const data = await safeJson<any>(response);
      return c.json({
        id: data.id,
        name: data.name,
        icon: data.icon ? `https://cdn.discordapp.com/icons/${data.id}/${data.icon}.png?size=256` : null,
        memberCount: data.approximate_member_count,
        presenceCount: data.approximate_presence_count,
        description: data.description,
        invite: data.vanity_url_code ? `https://discord.gg/${data.vanity_url_code}` : null,
      });
    } catch (err) {
      console.error("Discord guild:", err);
      return c.json({ error: "Failed to fetch guild" }, 500);
    }
  });

  // --- Favoris synchronisés (fichier JSON, la session est requise) ---

  router.get("/favorites", (c) => {
    const user = getSessionUser(c);
    if (!user) return c.json({ error: "Connexion requise." }, 401);
    return c.json({ favorites: readCommunity().favorites[user.id] || [] });
  });

  router.put("/favorites", async (c) => {
    const user = getSessionUser(c);
    if (!user) return c.json({ error: "Connexion requise." }, 401);
    const body = await c.req.json().catch(() => ({}) as any);
    const favorites = body?.favorites;
    if (!Array.isArray(favorites) || favorites.some((f: unknown) => typeof f !== "string")) {
      return c.json({ error: "favorites (array de strings) requis." }, 400);
    }
    const community = readCommunity();
    community.favorites[user.id] = favorites;
    writeCommunity(community);
    return c.json({ ok: true, favorites });
  });

  return router;
}
