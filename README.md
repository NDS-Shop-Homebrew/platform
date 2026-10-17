# NDS-Shop — Plateforme (`platform`)

Monorepo de l'écosystème **NDS-Shop** : publication de **ROMs Nintendo DS**
sur **Nintendo 3DS** via forwarders `.cia`.

La **base de données MySQL/MariaDB** est la source de vérité unique ; l'API
expose les données à l'application 3DS, au site web, à l'admin et au bot.

> 📄 Plan de refonte : `/home/rinzler/.opencode/plan/NDS-Shop-refonte.md`
> 📄 Migration : `../INSTRUCTION.md` · Mémoire : `../MEMORY.md`

## Structure

```
platform/
├── apps/
│   ├── api/              # API Hono (@nds-shop-api)
│   ├── web/              # site public Vite/React (@nds-shop-web)
│   ├── admin/
│   │   ├── backend/      # admin API Express (@nds-shop-admin-api)
│   │   └── frontend/     # admin UI Vite/React (@nds-shop-admin-web)
│   └── bot/
│       ├── (racine)      # bot Discord (@nds-shop-bot)
│       └── frontend/     # dashboard Vite/React (@nds-shop-bot-frontend)
├── packages/
│   └── db/               # schéma Prisma (@nds-shop-homebrew/prisma)
├── docker-compose.yml
├── Caddyfile
└── .github/workflows/ci.yml
```

## Prérequis

- Node.js ≥ 20 (voir `.nvmrc` → 22)
- npm ≥ 10 (workspaces)

## Installation

```bash
npm ci
npm run db:generate   # génère le client Prisma dans packages/db/generated
```

Copier l'environnement d'exemple puis le renseigner :

```bash
cp .env.example .env
```

## Scripts utiles

| Commande | Effet |
|---|---|
| `npm run db:generate` | Génère le client Prisma |
| `npm run db:push` | Applique le schéma à la BDD (`db push`) |
| `npm run typecheck` | Typecheck sur tous les workspaces |
| `npm run build` | Build sur tous les workspaces |

En dev, dans un workspace :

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
(80/443). Le stockage des ROMs est monté depuis `HOST_ROM_STORAGE_PATH`.

> ⚠️ Le frontend admin n'est pas encore servi par un conteneur : sa stratégie
> de service reste à trancher.

## État / points ouverts

Voir `../MEMORY.md`. Notamment : déduplication des schémas Prisma
(`apps/admin/backend`, `apps/bot`), unification du pipeline de génération des
artefacts (`.md`, `games.json`, `.unistore`), et bascule de la couche store de
l'app 3DS vers l'API.
