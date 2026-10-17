# syntax=docker/dockerfile:1

# ⚠️ Le frontend admin n'est pas servi ici (aucun `express.static`) : la façon
# de le servir reste à trancher (service dédié + routage Caddy).

FROM node:22-alpine
WORKDIR /app

# Contexte complet (respecte .dockerignore)
COPY . .

RUN npm ci --workspace @nds-shop-homebrew/prisma --workspace nds-shop-admin-api --include-workspace-root
RUN npm run db:generate

WORKDIR /app/apps/admin/backend
EXPOSE 4000
CMD ["npx", "ts-node", "src/server.ts"]
