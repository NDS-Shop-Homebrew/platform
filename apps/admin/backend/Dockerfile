# syntax=docker/dockerfile:1

# ⚠️ Transition : ce service utilise encore son propre schéma Prisma
# (`apps/admin/backend/prisma`) et tourne via ts-node. La déduplication du
# schéma Prisma vers `packages/db` est prévue en Phase 2 de la refonte.
# ⚠️ Le frontend admin n'est pas servi ici (aucun `express.static`) : la façon
# de le servir reste à trancher (service dédié + routage Caddy).

FROM node:22-alpine
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/admin/backend/package.json apps/admin/backend/
RUN npm ci --workspace nds-shop-admin-api --include-workspace-root

COPY apps/admin/backend apps/admin/backend
WORKDIR /app/apps/admin/backend
RUN npx prisma generate

EXPOSE 4000
CMD ["npx", "ts-node", "src/server.ts"]
