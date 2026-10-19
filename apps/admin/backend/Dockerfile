# syntax=docker/dockerfile:1

# Le frontend admin n'est pas servi ici (aucun `express.static`) : il est servi
# par le service dédié `admin-frontend` (apps/admin/frontend), et le reverse
# proxy route /api vers ce backend (voir README, « Reverse proxy »).

FROM node:22-alpine
WORKDIR /app

# Contexte complet (respecte .dockerignore)
COPY . .

RUN npm ci --workspace @nds-shop-homebrew/prisma --workspace nds-shop-admin-api --include-workspace-root
RUN npm run db:generate

WORKDIR /app/apps/admin/backend
EXPOSE 4000

# Cookies de session better-auth marqués « Secure » : l'interface est servie en
# HTTPS par le reverse proxy. À retirer uniquement pour tester en HTTP direct
# (sinon le navigateur rejette les cookies et la connexion boucle).
ENV NODE_ENV=production

CMD ["npx", "ts-node", "src/server.ts"]
