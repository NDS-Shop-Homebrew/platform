# syntax=docker/dockerfile:1

# Note : image mono-étape pour rester robuste (le package `packages/db` a un
# `postinstall` prisma generate qui exige le schéma présent). L'optimisation
# de la taille (étages séparés + prune des devDependencies) est un TODO.

FROM node:22-alpine
WORKDIR /app

# Contexte complet (respecte .dockerignore : pas de node_modules / dist / .git)
COPY . .

RUN npm ci
RUN npm run db:generate
RUN npm run build -w nds-shop-api

ENV NODE_ENV=production
WORKDIR /app/apps/api
EXPOSE 3000
CMD ["node", "dist/index.js"]
