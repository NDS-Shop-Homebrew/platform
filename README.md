# NDS-Shop — plateforme

Monorepo de l'écosystème NDS-Shop : publication de ROMs Nintendo DS sur
Nintendo 3DS, via des forwarders `.cia`.

La base de données MySQL/MariaDB est la source de vérité. L'API expose les
données à l'application 3DS, au site web, à l'admin et au bot Discord.

## Structure

| Chemin | Rôle |
|---|---|
| `apps/api` | API Hono (`nds-shop-api`) |
| `apps/web` | site public, Vite + React (`nds-shop-web`) |
| `apps/admin/backend` | API admin, Express (`nds-shop-admin-api`) |
| `apps/admin/frontend` | interface admin, Vite + React (`nds-shop-admin-web`) |
| `apps/bot` | bot Discord et son dashboard (`nds-shop-bot`) |
| `packages/db` | schéma Prisma (`@nds-shop-homebrew/prisma`) |

## Prérequis

- Node.js 20 ou plus récent
- npm 10 ou plus récent

## Installation

```bash
npm ci
npm run db:generate
cp .env.example .env
```

Renseigner ensuite les variables du fichier `.env`.

## Scripts

| Commande | Description |
|---|---|
| `npm run db:generate` | Génère le client Prisma |
| `npm run db:push` | Applique le schéma à la base |
| `npm run typecheck` | Typecheck de tous les workspaces |
| `npm run build` | Build de tous les workspaces |

Pour lancer un workspace en développement :

```bash
npm run dev -w nds-shop-api
npm run dev -w nds-shop-web
npm run dev -w nds-shop-admin-api
npm run dev -w nds-shop-bot
```

## API console

Servie par `apps/api` sous le préfixe `/api` :

| Endpoint | Rôle |
|---|---|
| `GET /v1/catalog?page=&limit=&since=&q=` | catalogue paginé et révision, `ETag` |
| `GET /v1/entries/:id` | une entrée (id, `titleId` ou slug) |
| `GET /v1/search?q=&limit=` | recherche |
| `GET /v1/download/:file` | ROM ou forwarder, support du `Range` |
| `GET /v1/assets/{icons,boxart,screenshots,qr,unistore,docs}/…` | médias et exports générés (dont l'atlas d'icônes) |
| `POST /api/build/unistore` | lance la génération des exports |
| `GET /api/build/status` | état de la génération |

### Site public

| Endpoint | Rôle |
|---|---|
| `GET /v1/stats` | statistiques (jeux, systèmes, téléchargements) |
| `GET /v1/requests` | demandes de jeux et votes |
| `POST /v1/requests/:id/vote` | vote (session requise) |
| `POST /v1/request` | nouvelle demande de jeu |
| `GET /v1/favorites` / `PUT /v1/favorites` | favoris synchronisés (session requise) |
| `GET /v1/team` | membres de l'équipe |
| `GET /v1/discord-user/:id`, `/v1/discord-presence/:id`, `/v1/discord-guild` | données Discord |
| `GET /v1/auth/discord` → `/v1/auth/discord/callback` | connexion Discord (OAuth2) |
| `GET /v1/auth/me`, `POST /v1/auth/logout` | session du site |
| `GET /v1/ndsdb/...` | métadonnées NDS par serial (`NDSDB_PATH`) |
| `GET /sitemap.xml`, `GET /rss.xml` | sitemap et flux RSS générés depuis la base (servis à la racine du domaine, hors `/api`) |

## Génération des exports

```bash
npm run generate -w nds-shop-api
```

Écrit `_ds/*.md`, `games.json`, les QR, l'atlas `unistore/*.t3x|.tdx` et `db.txt`
dans `apps/web/public` (surchargeable via `DOCS_DIR`).

## Docker

```bash
docker compose up -d --build
```

Services : `api` (3000), `web` (8080), `admin-backend` (4000), `bot`, `caddy`
(80 et 443). Les ROMs sont montées depuis `HOST_ROM_STORAGE_PATH`.

Le frontend admin n'est pas encore servi par un conteneur.
