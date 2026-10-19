# syntax=docker/dockerfile:1

# Note : image mono-étape pour rester robuste (le package `packages/db` a un
# `postinstall` prisma generate qui exige le schéma présent). L'optimisation
# de la taille (étages séparés + prune des devDependencies) est un TODO.

FROM node:22-alpine

# `make_cia_linux` (génération des forwarders .cia) est un binaire **glibc** :
# Alpine est musl et n'embarque pas son chargeur (`/lib64/ld-linux-x86-64.so.2`),
# d'où `gcompat` (sans lui : « not found »).
RUN apk add --no-cache gcompat

WORKDIR /app

# Contexte complet (respecte .dockerignore : pas de node_modules / dist / .git)
COPY . .

# Le bit exécutable vient de Git (100755) ; on le réaffirme au cas où l'arbre
# aurait été copié sans ses modes (sinon spawnSync échoue en EACCES).
RUN chmod +x apps/api/src/services/cia-builder/bin/make_cia_linux

RUN npm ci
RUN npm run db:generate
RUN npm run build -w nds-shop-api

ENV NODE_ENV=production
WORKDIR /app/apps/api
EXPOSE 3000
CMD ["node", "dist/index.js"]
