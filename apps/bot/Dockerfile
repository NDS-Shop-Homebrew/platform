# syntax=docker/dockerfile:1

# Image mono-étape (cohérente avec apps/api) : le bot sert son dashboard depuis
# `apps/bot/frontend/dist`, il faut donc installer et builder l'ensemble.
# Optimisation de taille = TODO.

FROM node:22-alpine
WORKDIR /app

# Contexte complet (respecte .dockerignore)
COPY . .

RUN npm ci
RUN npm run db:generate
RUN npm run build -w nds-shop-bot-frontend

WORKDIR /app/apps/bot

# Cookies de session better-auth marqués « Secure » : le tableau de bord est
# servi en HTTPS par le reverse proxy. À retirer uniquement pour tester en HTTP
# direct (sinon le navigateur rejette les cookies et la connexion boucle).
ENV NODE_ENV=production

CMD ["npx", "ts-node", "server.ts"]
