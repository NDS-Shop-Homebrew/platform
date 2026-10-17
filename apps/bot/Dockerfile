# syntax=docker/dockerfile:1

# ⚠️ Transition : le bot utilise encore son propre schéma Prisma
# (`apps/bot/prisma`) et tourne via ts-node. La déduplication vers
# `packages/db` est prévue en Phase 2 de la refonte.

# ─── Étape build du dashboard (frontend) ─────────────────────────────────────
FROM node:22-alpine AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/bot/frontend/package.json apps/bot/frontend/
RUN npm ci --workspace nds-shop-bot-frontend --include-workspace-root
COPY apps/bot/frontend apps/bot/frontend
RUN npm run build -w nds-shop-bot-frontend

# ─── Étape runtime (bot + dashboard) ─────────────────────────────────────────
FROM node:22-alpine AS runtime
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/bot/package.json apps/bot/
RUN npm ci --workspace nds-shop-bot --include-workspace-root

COPY apps/bot apps/bot
COPY --from=frontend /app/apps/bot/frontend/dist apps/bot/frontend/dist

WORKDIR /app/apps/bot
RUN npx prisma generate

CMD ["npx", "ts-node", "server.ts"]
