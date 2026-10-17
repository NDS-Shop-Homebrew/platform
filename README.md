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

## Docker

```bash
docker compose up -d --build
```

Services : `api` (3000), `web` (8080), `admin-backend` (4000), `bot`, `caddy`
(80 et 443). Les ROMs sont montées depuis `HOST_ROM_STORAGE_PATH`.

Le frontend admin n'est pas encore servi par un conteneur.
