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
| `GET /v1/assets/{icons,boxart,screenshots,qr,atlas,docs}/…` | médias et exports générés (dont l'atlas d'icônes) |
| `POST /api/build/exports` | lance la génération des exports |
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

Écrit `_ds/*.md`, `games.json`, les QR, les atlas d'icônes `atlas/*.t3x|.tdx`
et `db.txt` dans `apps/web/public` (surchargeable via `DOCS_DIR`).

L'atlas `.t3x` est compilé par `tex3ds` (devkitPro), vendorisé dans
`apps/api/src/services/cia-builder/bin/`. Comme `make_cia_linux`, c'est un
binaire glibc : l'image API repose sur Debian (`node:22-bookworm-slim`) et non
Alpine. Sans `tex3ds`, l'atlas n'est pas produit et les URL `.t3x`/`.tdx`
répondent 404.

## Docker

```bash
docker compose up -d --build
```

Services : `api` (3000), `web` (8080), `admin-backend` (4000),
`admin-frontend` (4001) et `bot` (3004, tableau de bord). Les ROMs et les
fichiers générés sont montés depuis `HOST_ROM_STORAGE_PATH`. La base MariaDB
(`docker-compose.db.yml`) et le stockage (`docker-compose.storage.yml`) se
lancent séparément : ce sont des aides de développement local, la production
utilise un conteneur dédié pour la base (voir `PROXMOX_DEPLOYMENT.md`).

## Reverse proxy

Le TLS et le routage des domaines ne sont pas assurés par cette composition :
les conteneurs publient leurs ports en clair et un reverse proxy en amont
s'occupe du reste. La plateforme est prévue pour **Nginx Proxy Manager** :
quatre « Proxy Host » à créer, avec un certificat Let's Encrypt sur chacun.

| Domaine | Proxy Host (cible) | Emplacements personnalisés |
|---|---|---|
| `db-nds-shop.fr` | `:8080` (site public) | `/api`, `/rss.xml`, `/sitemap.xml` → `:3000` |
| `api.db-nds-shop.fr` | `:3000` (API console) | — |
| `upload.db-nds-shop.fr` | `:4001` (interface d'administration) | `/api` → `:4000` (API admin) |
| `bot.db-nds-shop.fr` | `:3004` (tableau de bord du bot) | — |

Chaque emplacement personnalisé reprend l'hôte de son Proxy Host et se limite au
chemin et au port cibles. Le nom d'hôte de chaque cible est l'adresse de la
machine qui exécute Docker (IP privée). Les ports 3000, 3004, 4000, 4001 et 8080
ne doivent être joignables que par le reverse proxy.

> ⚠️ **Ne retirez pas le préfixe `/api`.** L'API publique **et** l'API
> d'administration le portent elles-mêmes dans leurs routes (`/api/v1/...`,
> `/api/upload`, `/api/admin`, `/api/auth/...`) : les requêtes doivent donc
> arriver au conteneur **inchangées**. Le comportement par défaut de NPM
> (`proxy_pass` sans barre oblique finale) fait exactement cela. Une barre
> oblique ajoutée à un `proxy_pass` personnalisé dans l'onglet *Advanced* le
> supprimerait, et tout renverrait `404`.

`/api` reste en **même origine** sur chaque domaine : le site public,
l'interface d'administration et le tableau de bord du bot appellent leurs API
respectives par des chemins relatifs, sans CORS. L'application 3DS utilise de
son côté directement `https://api.db-nds-shop.fr`.
